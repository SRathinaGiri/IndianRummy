// neuro-policy.mjs - Master plus a small neural network that corrects Master's judgement.
// The code lives in the game (app/rummy-logic.js) so the trained network behaves identically in the app;
// this file just re-exports it for the training kit. See the comments there for how it works.
export { NeuroPolicy, N_IN, N_HID, N_DRAW, N_PARAMS, MASTER_NEURAL_PARAMS } from '../sim.mjs';
