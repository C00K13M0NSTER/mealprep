-- Recipe photos and import screenshots, private per household.
-- Stored in D1 instead of R2 so the app runs on Cloudflare's free plan without an R2
-- subscription. Base64 text on purpose: D1 hands BLOBs back as number arrays, which
-- would cost far more CPU time to turn into a response body.
CREATE TABLE images (
  tenant_id TEXT NOT NULL,
  key TEXT NOT NULL,
  kind TEXT NOT NULL,
  content_type TEXT NOT NULL,
  data_base64 TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, key)
);
CREATE INDEX idx_images_cleanup ON images (kind, created_at);
