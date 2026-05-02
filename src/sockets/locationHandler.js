const {
  saveLocation,
  getTripByTrackingId,
  updateTripStatus,
} = require('../models/queries');

const setupSocketHandlers = (io) => {
  io.on('connection', (socket) => {
    console.log('New client connected:', socket.id);

    socket.on('join-admin-live-tracking', () => {
      socket.join('admin-live-tracking');

      socket.emit('admin-live-tracking-joined', {
        success: true,
        message: 'Admin live tracking connected',
      });
    });

    socket.on('join-trip', async (payload) => {
      const trackingId =
        typeof payload === 'object' && payload !== null
          ? payload.trackingId || payload.id
          : payload;

      const driverId =
        typeof payload === 'object' && payload !== null
          ? payload.driverId || null
          : null;

      if (!trackingId) {
        socket.emit('room-joined', {
          success: false,
          message: 'Tracking ID missing',
        });
        return;
      }

      try {
        const trip = await getTripByTrackingId(trackingId);

        if (!trip) {
          socket.emit('room-joined', {
            success: false,
            message: 'Trip not found',
          });
          return;
        }

        socket.join(`trip-${trackingId}`);
        socket.data.trackingId = trackingId;
        socket.data.driverId = driverId || trip.driver_id || null;

        console.log(`Driver joined room: trip-${trackingId}`);

        socket.emit('room-joined', {
          success: true,
          tripId: trip.id,
          tripStatus: trip.status,
          assignedDriverId: trip.driver_id || null,
        });
      } catch (error) {
        console.error('Error joining trip:', error);
        socket.emit('room-joined', {
          success: false,
          message: 'Error joining trip',
        });
      }
    });

    socket.on('join-trip-customer', async (trackingId) => {
      if (!trackingId) {
        socket.emit('room-joined-customer', {
          success: false,
          message: 'Tracking ID missing',
        });
        return;
      }

      try {
        const trip = await getTripByTrackingId(trackingId);

        if (!trip) {
          socket.emit('room-joined-customer', {
            success: false,
            message: 'Trip not found',
          });
          return;
        }

        socket.join(`trip-${trackingId}`);
        socket.data.trackingId = trackingId;

        console.log(`Customer joined room: trip-${trackingId}`);

        socket.emit('room-joined-customer', {
          success: true,
          tripStatus: trip.status || 'pending',
          tripId: trip.id,
        });
      } catch (error) {
        console.error('Customer join error:', error);
        socket.emit('room-joined-customer', {
          success: false,
          message: 'Error joining customer room',
        });
      }
    });

    socket.on('update-location', async (data) => {
      try {
        const latitude = data?.latitude ?? data?.lat;
        const longitude = data?.longitude ?? data?.lng;
        const tripId = data?.tripId ?? data?.trip_id;
        const trackingId = data?.trackingId;
        const driverId = data?.driverId || socket.data.driverId || null;

        if (latitude == null || longitude == null || !tripId || !trackingId) {
          socket.emit('location-error', {
            message: 'Missing fields: latitude, longitude, tripId, trackingId',
          });
          return;
        }

        let trip = await getTripByTrackingId(trackingId);

        if (!trip) {
          socket.emit('location-error', {
            message: 'Trip not found',
          });
          return;
        }

        const currentStatus = String(trip.status || '').toLowerCase();

        if (['completed', 'done', 'cancelled', 'closed'].includes(currentStatus)) {
          socket.emit('location-error', {
            message: `Cannot update location for ${trip.status} trip`,
          });
          return;
        }

        if (currentStatus === 'pending' || currentStatus === 'active') {
          const updatedTrip = await updateTripStatus(trip.id, 'in-progress');

          if (updatedTrip) {
            trip = { ...trip, status: updatedTrip.status };

            io.to(`trip-${trackingId}`).emit('trip-status-updated', {
              tripId: trip.id,
              trackingId,
              status: updatedTrip.status,
            });

            io.to('admin-live-tracking').emit('trip-status-updated', {
              tripId: trip.id,
              trackingId,
              status: updatedTrip.status,
            });
          }
        }

        await saveLocation(trip.id, latitude, longitude);

        const livePayload = {
          tripId: trip.id,
          trackingId,
          latitude: Number(latitude),
          longitude: Number(longitude),
          timestamp: new Date().toISOString(),
          driverId: trip.driver_id || driverId || null,
          tripStatus: trip.status || 'in-progress',
        };

        io.to(`trip-${trackingId}`).emit('location-updated', livePayload);
        io.to('admin-live-tracking').emit('location-updated', livePayload);

        socket.emit('location-saved', { success: true });
      } catch (error) {
        console.error('Error updating location:', error);
        socket.emit('location-error', {
          message: 'Failed to save location',
          error: error.message,
        });
      }
    });

    socket.on('trip-status-updated', async (data) => {
      try {
        const { trackingId, tripId, status } = data || {};

        if (!trackingId || !status) return;

        let finalTripId = tripId;

        if (!finalTripId) {
          const trip = await getTripByTrackingId(trackingId);
          if (!trip) return;
          finalTripId = trip.id;
        }

        await updateTripStatus(finalTripId, status);

        console.log(`trip-status-updated relayed: trip-${trackingId} → ${status}`);

        io.to(`trip-${trackingId}`).emit('trip-status-updated', {
          tripId: finalTripId,
          trackingId,
          status,
        });

        io.to('admin-live-tracking').emit('trip-status-updated', {
          tripId: finalTripId,
          trackingId,
          status,
        });
      } catch (error) {
        console.error('Trip status socket update error:', error);
      }
    });

    socket.on('disconnect', () => {
      console.log('Client disconnected:', socket.id);
    });

    socket.on('error', (error) => {
      console.error('Socket error:', error);
    });
  });
};

module.exports = setupSocketHandlers;