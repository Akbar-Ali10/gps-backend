const { io } = require('socket.io-client');

const trackingId = process.argv[2];

if (!trackingId) {
  console.log('\n✗  No tracking ID supplied.');
  console.log('   Usage: node src/test-driver.js trip-10\n');
  process.exit(1);
}

const SOCKET_URL = process.env.SOCKET_URL || 'http://127.0.0.1:5000';

console.log(`Connecting to backend: ${SOCKET_URL}`);
console.log(`Using tracking ID: ${trackingId}`);

const socket = io(SOCKET_URL, {
  transports: ['websocket'],
  reconnection: true,
  reconnectionAttempts: 5,
  reconnectionDelay: 1000,
  timeout: 10000,
});

let tripId = null;
let step = 0;

const fakeRoute = [
  { latitude: 24.8607, longitude: 67.0011 },
  { latitude: 24.8615, longitude: 67.0050 },
  { latitude: 24.8630, longitude: 67.0100 },
  { latitude: 24.8655, longitude: 67.0155 },
  { latitude: 24.8680, longitude: 67.0210 },
];

socket.on('connect', () => {
  console.log(`✓ Connected to backend via socket: ${socket.id}`);
  socket.emit('join-trip', { trackingId, role: 'driver' });
});

socket.on('connect_error', (err) => {
  console.log(`\n✗  Cannot connect to backend: ${err.message}`);
  console.log('   Make sure backend is running on port 5000.\n');
});

socket.on('room-joined', (data) => {
  if (!data.success) {
    console.log(`✗  Trip join failed: ${data.message}`);
    process.exit(1);
  }

  tripId = data.tripId;
  console.log(`✓ Joined trip room successfully. tripId=${tripId}`);
  console.log('▶ Starting fake GPS updates...\n');

  const interval = setInterval(() => {
    if (step >= fakeRoute.length) {
      clearInterval(interval);
      console.log('\n✓ Finished sending test locations.');
      socket.disconnect();
      process.exit(0);
    }

    const point = fakeRoute[step];
    console.log(
      `→ Sending location ${step + 1}/${fakeRoute.length}: ${point.latitude}, ${point.longitude}`
    );

    socket.emit('update-location', {
      tripId,
      trackingId,
      latitude: point.latitude,
      longitude: point.longitude,
      timestamp: new Date().toISOString(),
    });

    step += 1;
  }, 3000);
});

socket.on('location-saved', () => {
  console.log('✓ Location saved');
});

socket.on('location-error', (err) => {
  console.log('✗ Location error:', err);
});

socket.on('disconnect', () => {
  console.log('⛔ Test driver disconnected');
});