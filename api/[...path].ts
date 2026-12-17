import { app } from '../server';

// Route all /api/* requests through the existing Express AI gateway.
// Local development still uses the Express + WebSocket server directly.
export const config = {
  maxDuration: 60,
};

export default app;
