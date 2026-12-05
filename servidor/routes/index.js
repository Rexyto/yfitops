import apiRoutes from './api.js';
import webRoutes from './web.js';
import botRoutes from './bot.js';
import pcRoutes from './pc.js';
import globalRoutes from './global.js';
import creatorRoutes from './creators.js';
import { registerSpotifyCallback } from '../lib/spotify.js';

export function attachRoutes(app) {
  registerSpotifyCallback(app);
  creatorRoutes(app);
  globalRoutes(app);
  webRoutes(app);
  apiRoutes(app);
  botRoutes(app);
  pcRoutes(app);
}
