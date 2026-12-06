import { Hono } from 'hono';
import { todayIso, weekStartOf } from '../../shared/dates';
import { fitnessProfileSchema, fitnessShoppingSchema, fitnessSwapSchema } from '../../shared/schemas';
import type { FitnessDto } from '../../shared/types';
import { createDb } from '../db/client';
import type { AppContext } from '../env';
import { parseBody } from '../middleware/errors';
import { addFitnessToShopping, getFitness, saveFitnessProfile, swapFitnessMeal } from '../services/fitness';

export const fitnessRoutes = new Hono<AppContext>();

/** The week the client asks for, else the current one. Validated by the service. */
const weekOf = (query: string | undefined) => query ?? weekStartOf(todayIso());

fitnessRoutes.get('/fitness/:memberId', async (c) => {
  return c.json<FitnessDto>(await getFitness(createDb(c.env.DB), c.var.repos, c.req.param('memberId'), weekOf(c.req.query('week'))));
});

fitnessRoutes.put('/fitness/:memberId', async (c) => {
  const profile = await parseBody(c, fitnessProfileSchema);
  return c.json<FitnessDto>(
    await saveFitnessProfile(createDb(c.env.DB), c.var.repos, c.req.param('memberId'), weekOf(c.req.query('week')), profile),
  );
});

fitnessRoutes.post('/fitness/:memberId/swap', async (c) => {
  const { date, slot } = await parseBody(c, fitnessSwapSchema);
  return c.json<FitnessDto>(await swapFitnessMeal(createDb(c.env.DB), c.var.repos, c.req.param('memberId'), weekStartOf(date), date, slot));
});

fitnessRoutes.post('/fitness/:memberId/shopping', async (c) => {
  const { weekStart } = await parseBody(c, fitnessShoppingSchema);
  return c.json(await addFitnessToShopping(createDb(c.env.DB), c.var.repos, c.req.param('memberId'), weekStart));
});
