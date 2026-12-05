import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { SOURCES, type SourceKey } from '../../shared/domain';
import { importPhotosSchema, importTextSchema, importUrlSchema } from '../../shared/schemas';
import type { ImportDraftDto } from '../../shared/types';
import { Icon, type IconName } from '../components/icons';
import { Button, Field, IconButton, Notice, PageHeader, Spinner, cx, useToast } from '../components/ui';
import { ApiError, api, errorMessage } from '../lib/api';
import { ImageError, downscaleImage } from '../lib/image';

type Tab = 'link' | 'text' | 'photos';

const TABS: readonly { key: Tab; label: string; icon: IconName }[] = [
  { key: 'link', label: 'Link', icon: 'link' },
  { key: 'text', label: 'Text', icon: 'text' },
  { key: 'photos', label: 'Fotos', icon: 'camera' },
];
const PANEL_ID = 'import-panel';
/** "Webseite" is covered by the link import, "Neuvorschlag" is reserved for the system. */
const IMPORT_SOURCES = SOURCES.filter((source) => source.key !== 'generated' && source.key !== 'web');
const MAX_PHOTOS = 6;
/** Errors after which typing the recipe in by hand is the sensible next step. */
const MANUAL_CODES = new Set(['ai_unavailable', 'no_recipe_found', 'extraction_failed']);
const SOURCE_REF_HINTS: Partial<Record<SourceKey, string>> = {
  jamie: 'Buchtitel + Seitenzahl',
  sizezero: 'Programm-Phase / Woche',
  instagram: 'z. B. Titel des Beitrags',
  kptncook: 'z. B. Name des Rezepts in der App',
};
const INVALID_URL = 'Bitte eine gültige URL eingeben.';

type FieldErrors = Record<string, string>;

/** People paste "chefkoch.de/…" without a scheme; the API expects a full URL. */
function normalizeUrl(raw: string): string {
  const url = raw.trim();
  return !url || /^[a-z][a-z0-9+.-]*:/i.test(url) ? url : `https://${url}`;
}

function isInstagramUrl(url: string): boolean {
  try {
    return /(^|\.)(instagram\.com|instagr\.am)$/i.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function toFieldErrors(issues: readonly { path: PropertyKey[]; message: string }[]): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? 'form');
    // Schema messages written for users are German; the library defaults are not.
    errors[key] ??= /Bitte/.test(issue.message) ? issue.message : key === 'sourceUrl' || key === 'url' ? INVALID_URL : 'Bitte prüfe diese Eingabe.';
  }
  return errors;
}

/** The shared schema accepts any URL scheme; a source link must be a web address. */
const webUrlError = (key: string, url: string | null): FieldErrors => (url && !/^https?:\/\//i.test(url) ? { [key]: INVALID_URL } : {});

// ------------------------------------------------------------------ photo uploads
interface Photo {
  id: number;
  name: string;
  /** Object URL of the downscaled image; null until it has been processed. */
  previewUrl: string | null;
  status: 'uploading' | 'done' | 'error';
  key: string | null;
  error: string | null;
}

function usePhotoUploads() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const lastId = useRef(0);
  const objectUrls = useRef(new Set<string>());
  const disposed = useRef(false);

  useEffect(() => {
    disposed.current = false;
    const urls = objectUrls.current;
    return () => {
      disposed.current = true;
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  const patch = (id: number, values: Partial<Photo>) =>
    setPhotos((current) => current.map((photo) => (photo.id === id ? { ...photo, ...values } : photo)));

  /** Downscales and uploads one after the other: several full-size camera photos at once exhaust a tablet's memory. */
  const add = (files: File[]) => {
    const entries = files.map((file) => ({ file, id: ++lastId.current }));
    setPhotos((current) => [
      ...current,
      ...entries.map(({ file, id }): Photo => ({ id, name: file.name, previewUrl: null, status: 'uploading', key: null, error: null })),
    ]);
    void (async () => {
      for (const { file, id } of entries) {
        if (disposed.current) return;
        try {
          const blob = await downscaleImage(file);
          if (disposed.current) return;
          const previewUrl = URL.createObjectURL(blob);
          objectUrls.current.add(previewUrl);
          patch(id, { previewUrl });
          const { key } = await api.upload(blob, 'import');
          patch(id, { status: 'done', key });
        } catch (error) {
          patch(id, { status: 'error', error: error instanceof ImageError ? error.message : errorMessage(error) });
        }
      }
    })();
  };

  const remove = (photo: Photo) => {
    if (photo.previewUrl) {
      URL.revokeObjectURL(photo.previewUrl);
      objectUrls.current.delete(photo.previewUrl);
    }
    setPhotos((current) => current.filter((entry) => entry.id !== photo.id));
  };

  return { photos, add, remove };
}

// ------------------------------------------------------------------ page
export function ImportPage() {
  const navigate = useNavigate();
  const toast = useToast();
  const [tab, setTab] = useState<Tab>('link');
  const [errors, setErrors] = useState<FieldErrors>({});

  const [link, setLink] = useState('');

  const [textSource, setTextSource] = useState<SourceKey>('instagram');
  const [text, setText] = useState('');
  const [textUrl, setTextUrl] = useState('');
  const [textRef, setTextRef] = useState('');

  const [photoSource, setPhotoSource] = useState<SourceKey>('jamie');
  const [photoRef, setPhotoRef] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const { photos, add: addPhotos, remove: removePhoto } = usePhotoUploads();
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);

  const extract = useMutation({
    mutationFn: (run: () => Promise<ImportDraftDto>) => run(),
    // The draft is never saved here: the form shows it for the mandatory review first.
    onSuccess: ({ draft, warnings, method }) => navigate('/rezepte/neu', { state: { draft, warnings, method } }),
  });
  const busy = extract.isPending;
  const offerManual = extract.error instanceof ApiError && MANUAL_CODES.has(extract.error.code ?? '');

  const switchTab = (next: Tab) => {
    setTab(next);
    setErrors({});
    extract.reset();
  };

  const onTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!delta || busy) return;
    event.preventDefault();
    const index = TABS.findIndex((entry) => entry.key === tab);
    const next = TABS[(index + delta + TABS.length) % TABS.length];
    if (!next) return;
    switchTab(next.key);
    document.getElementById(`${PANEL_ID}-tab-${next.key}`)?.focus();
  };

  const linkUrl = normalizeUrl(link);
  const linkIsInstagram = isInstagramUrl(linkUrl);
  const continueWithText = () => {
    setTextSource('instagram');
    setTextUrl(linkUrl);
    switchTab('text');
  };

  const photoLinkVisible = photoSource === 'instagram' || photoSource === 'kptncook';
  const uploading = photos.filter((photo) => photo.status === 'uploading').length;
  const uploaded = photos.filter((photo) => photo.status === 'done');
  const failed = photos.length - uploading - uploaded.length;

  const onFilesPicked = (input: HTMLInputElement) => {
    const files = [...(input.files ?? [])];
    // Clearing the input lets the same file be picked again later.
    input.value = '';
    const free = MAX_PHOTOS - photos.length;
    if (files.length > free) toast(`Es sind höchstens ${MAX_PHOTOS} Fotos pro Rezept möglich.`, 'info');
    if (free > 0 && files.length) addPhotos(files.slice(0, free));
    setErrors({});
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    extract.reset();

    let found: FieldErrors;
    let run: () => Promise<ImportDraftDto>;
    if (tab === 'link') {
      const parsed = importUrlSchema.safeParse({ url: linkUrl });
      found = parsed.success ? webUrlError('url', linkUrl) : toFieldErrors(parsed.error.issues);
      run = () => api.importUrl(linkUrl);
    } else if (tab === 'text') {
      const input = { text, source: textSource, sourceUrl: normalizeUrl(textUrl) || null, sourceRef: textRef.trim() || null };
      const parsed = importTextSchema.safeParse(input);
      found = parsed.success ? webUrlError('sourceUrl', input.sourceUrl) : toFieldErrors(parsed.error.issues);
      run = () => api.importText(input);
    } else {
      const input = {
        imageKeys: uploaded.flatMap((photo) => (photo.key ? [photo.key] : [])),
        source: photoSource,
        sourceUrl: (photoLinkVisible && normalizeUrl(photoUrl)) || null,
        sourceRef: photoRef.trim() || null,
      };
      const parsed = importPhotosSchema.safeParse(input);
      found = parsed.success ? webUrlError('sourceUrl', input.sourceUrl) : toFieldErrors(parsed.error.issues);
      run = () => api.importPhotos(input);
    }
    setErrors(found);
    if (Object.keys(found).length === 0) extract.mutate(run);
  };

  const sourceOptions = IMPORT_SOURCES.map((source) => (
    <option key={source.key} value={source.key}>
      {source.label}
    </option>
  ));

  return (
    <div className="page">
      <Link to="/rezepte" className="text-forest-800 mb-2 inline-flex min-h-11 items-center gap-1 font-semibold hover:underline">
        <Icon name="chevronLeft" size={18} />
        Alle Rezepte
      </Link>
      <PageHeader
        title="Rezept importieren"
        subtitle="Link, Text oder Fotos – wir lesen das Rezept aus, du prüfst es, und erst dann wird gespeichert."
      />

      <div className="mx-auto max-w-3xl">
        <div role="tablist" aria-label="Art des Imports" onKeyDown={onTabKeyDown} className="bg-forest-100 mb-4 inline-flex rounded-full p-1">
          {TABS.map((entry) => {
            const selected = entry.key === tab;
            return (
              <button
                key={entry.key}
                id={`${PANEL_ID}-tab-${entry.key}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={PANEL_ID}
                tabIndex={selected ? 0 : -1}
                disabled={busy}
                onClick={() => switchTab(entry.key)}
                className={cx(
                  'inline-flex min-h-11 items-center gap-2 rounded-full px-4 font-semibold transition-colors disabled:opacity-60 sm:px-6',
                  selected ? 'bg-forest-900 text-white' : 'text-forest-900 hover:bg-forest-200',
                )}
              >
                <Icon name={entry.icon} size={17} />
                {entry.label}
              </button>
            );
          })}
        </div>

        <div role="tabpanel" id={PANEL_ID} aria-labelledby={`${PANEL_ID}-tab-${tab}`} className="card p-5 sm:p-6">
          <form noValidate onSubmit={onSubmit}>
            <fieldset disabled={busy} className="grid min-w-0 gap-4">
              {tab === 'link' ? (
                <>
                  <Field
                    label="Link zum Rezept"
                    error={errors.url}
                    hint="Funktioniert mit jeder Rezept-Webseite, die strukturierte Rezeptdaten liefert, und mit Teilen-Links aus KptnCook."
                  >
                    {(field) => (
                      <input
                        {...field}
                        className="input"
                        type="url"
                        inputMode="url"
                        autoComplete="off"
                        autoCapitalize="none"
                        maxLength={1000}
                        placeholder="https://…"
                        value={link}
                        onChange={(event) => setLink(event.target.value)}
                      />
                    )}
                  </Field>
                  {linkIsInstagram ? (
                    <Notice
                      tone="warn"
                      action={
                        <Button size="sm" icon="text" onClick={continueWithText}>
                          Als Text einfügen
                        </Button>
                      }
                    >
                      Instagram-Links lassen sich nicht abrufen. Kopiere die Caption und füge sie als Text ein – den Link übernehmen wir
                      als Quelle.
                    </Notice>
                  ) : (
                    <p className="text-muted text-sm">
                      Instagram-Links lassen sich nicht abrufen – nutze dafür „Text“ (Caption einfügen) oder „Fotos“ (Screenshots).
                    </p>
                  )}
                </>
              ) : tab === 'text' ? (
                <>
                  <Field label="Quelle" className="sm:max-w-xs">
                    {(field) => (
                      <select {...field} className="input" value={textSource} onChange={(event) => setTextSource(event.target.value as SourceKey)}>
                        {sourceOptions}
                      </select>
                    )}
                  </Field>
                  <Field
                    label="Rezepttext"
                    error={errors.text}
                    hint="Caption oder Rezepttext mit Zutaten und Zubereitung einfügen (mindestens 20 Zeichen)."
                  >
                    {(field) => (
                      <textarea
                        {...field}
                        className="input"
                        rows={10}
                        maxLength={20000}
                        value={text}
                        onChange={(event) => setText(event.target.value)}
                      />
                    )}
                  </Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Link zum Beitrag (optional)" error={errors.sourceUrl}>
                      {(field) => (
                        <input
                          {...field}
                          className="input"
                          type="url"
                          inputMode="url"
                          autoComplete="off"
                          autoCapitalize="none"
                          maxLength={1000}
                          placeholder="https://…"
                          value={textUrl}
                          onChange={(event) => setTextUrl(event.target.value)}
                        />
                      )}
                    </Field>
                    <Field label="Quellenangabe (optional)" error={errors.sourceRef} hint={SOURCE_REF_HINTS[textSource]}>
                      {(field) => (
                        <input
                          {...field}
                          className="input"
                          autoComplete="off"
                          maxLength={200}
                          value={textRef}
                          onChange={(event) => setTextRef(event.target.value)}
                        />
                      )}
                    </Field>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="Quelle">
                      {(field) => (
                        <select {...field} className="input" value={photoSource} onChange={(event) => setPhotoSource(event.target.value as SourceKey)}>
                          {sourceOptions}
                        </select>
                      )}
                    </Field>
                    <Field label="Quellenangabe" error={errors.sourceRef} hint={SOURCE_REF_HINTS[photoSource]}>
                      {(field) => (
                        <input
                          {...field}
                          className="input"
                          autoComplete="off"
                          maxLength={200}
                          value={photoRef}
                          onChange={(event) => setPhotoRef(event.target.value)}
                        />
                      )}
                    </Field>
                    {photoLinkVisible ? (
                      <Field label="Link zum Beitrag (optional)" error={errors.sourceUrl} className="sm:col-span-2">
                        {(field) => (
                          <input
                            {...field}
                            className="input"
                            type="url"
                            inputMode="url"
                            autoComplete="off"
                            autoCapitalize="none"
                            maxLength={1000}
                            placeholder="https://…"
                            value={photoUrl}
                            onChange={(event) => setPhotoUrl(event.target.value)}
                          />
                        )}
                      </Field>
                    ) : null}
                  </div>

                  <div role="group" aria-label="Fotos">
                    <p className="label" aria-hidden="true">
                      Fotos ({photos.length} von {MAX_PHOTOS})
                    </p>
                    <p className="text-muted mb-3 text-sm">
                      Buchseite oder Screenshots, gut lesbar und möglichst gerade. Mehrere Fotos für lange Rezepte sind möglich.
                    </p>
                    <input
                      ref={fileInput}
                      type="file"
                      accept="image/*"
                      multiple
                      hidden
                      onChange={(event) => onFilesPicked(event.currentTarget)}
                    />
                    <input
                      ref={cameraInput}
                      type="file"
                      accept="image/*"
                      capture="environment"
                      hidden
                      onChange={(event) => onFilesPicked(event.currentTarget)}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button icon="upload" disabled={photos.length >= MAX_PHOTOS} onClick={() => fileInput.current?.click()}>
                        Fotos auswählen
                      </Button>
                      <Button icon="camera" disabled={photos.length >= MAX_PHOTOS} onClick={() => cameraInput.current?.click()}>
                        Foto aufnehmen
                      </Button>
                    </div>
                    {errors.imageKeys ? <p className="text-danger mt-2 text-sm">{errors.imageKeys}</p> : null}

                    {photos.length ? (
                      <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                        {photos.map((photo, index) => (
                          <li key={photo.id} className="border-line bg-forest-50 relative overflow-hidden rounded-2xl border">
                            {photo.previewUrl ? (
                              <img src={photo.previewUrl} alt={`Foto ${index + 1}`} className="aspect-[3/4] w-full object-cover" />
                            ) : (
                              <div className="text-muted flex aspect-[3/4] w-full items-center justify-center p-3 text-center text-sm break-all">
                                {photo.name || `Foto ${index + 1}`}
                              </div>
                            )}
                            <IconButton
                              icon="x"
                              label={`Foto ${index + 1} entfernen`}
                              className="border-line absolute top-1.5 right-1.5 border bg-white shadow"
                              onClick={() => removePhoto(photo)}
                            />
                            <p
                              className={cx(
                                'flex min-h-9 items-center gap-1.5 px-2.5 py-1.5 text-sm font-semibold',
                                photo.status === 'error' ? 'bg-danger-soft text-danger' : 'text-forest-900 bg-white',
                              )}
                            >
                              {photo.status === 'uploading' ? (
                                <>
                                  <Spinner size={16} /> Wird hochgeladen …
                                </>
                              ) : photo.status === 'done' ? (
                                <>
                                  <Icon name="check" size={16} /> Hochgeladen
                                </>
                              ) : (
                                <>
                                  <Icon name="alert" size={16} className="shrink-0" /> {photo.error}
                                </>
                              )}
                            </p>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    <p className="sr-only" role="status">
                      {photos.length
                        ? `${uploaded.length} von ${photos.length} Fotos hochgeladen${failed ? `, ${failed} fehlgeschlagen` : ''}.`
                        : ''}
                    </p>
                  </div>
                </>
              )}

              <div>
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  icon="sparkle"
                  loading={busy}
                  disabled={tab === 'link' ? linkIsInstagram : tab === 'photos' ? uploading > 0 || uploaded.length === 0 : false}
                >
                  {busy ? 'Rezept wird gelesen …' : 'Rezept auslesen'}
                </Button>
              </div>
            </fieldset>
          </form>

          <div aria-live="polite" className={cx(busy || extract.isError ? 'mt-4' : undefined)}>
            {busy ? (
              <p className="text-muted">
                Rezept wird gelesen … Das kann einen Moment dauern. Danach kannst du alles prüfen und korrigieren.
              </p>
            ) : extract.isError ? (
              <Notice
                tone="error"
                action={
                  offerManual ? (
                    <Link
                      to="/rezepte/neu"
                      className="border-line text-ink inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-full border bg-white px-3.5 text-sm font-semibold hover:bg-forest-50"
                    >
                      <Icon name="edit" size={16} />
                      Manuell anlegen
                    </Link>
                  ) : undefined
                }
              >
                {errorMessage(extract.error)}
              </Notice>
            ) : null}
          </div>
        </div>

        <p className="text-muted mt-5 text-sm">
          Importierte Rezepte sind nur für den privaten Gebrauch in eurem Haushalt bestimmt. Die Quelle wird immer mitgespeichert.
        </p>
      </div>
    </div>
  );
}
