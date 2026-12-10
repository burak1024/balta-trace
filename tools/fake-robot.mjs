// Fake robot for testing Balta Trace without hardware (same as the app's "Practice robot" button).
// Run: npm run fake-robot   then set Settings → Robot address = localhost, and drive with your controller.
import { startFakeRobot } from '../src/fake/server.mjs';

startFakeRobot({ log: console.log })
  .then(() => console.log('Fake robot NT4 server on ws://localhost:5810 — set Balta Trace Settings → Robot address = localhost'))
  .catch((e) => { console.error(e.code === 'EADDRINUSE' ? 'Port 5810 is busy — a fake robot (or the simulator) is already running.' : e.message); process.exit(1); });
