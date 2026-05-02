const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
require('dotenv').config();

const setupSocketHandlers = require('./sockets/locationHandler');
const trackingRoutes = require('./routes/tracking');

const app = express();
const server = http.createServer(app);

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';

const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST', 'PUT'],
  },
});

app.use(
  cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  })
);

app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'Server is running' });
});

app.use('/api', trackingRoutes);

setupSocketHandlers(io);

const PORT = process.env.PORT || 5000;

server.listen(PORT, '0.0.0.0', () => {
  console.log(`✓ Server running on 0.0.0.0:${PORT}`);
  console.log(`✓ Frontend URL: ${FRONTEND_URL}`);
  console.log(`✓ Local API: http://localhost:${PORT}/api`);
});