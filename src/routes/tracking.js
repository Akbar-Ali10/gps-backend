const express = require('express');
const nodemailer = require('nodemailer');
const router = express.Router();

const {
  getTripByTrackingId,
  getTripById,
  getLatestLocation,
  getLocationHistory,
  createOrder,
  updateTripStatus,
  updatePaymentStatus,
  submitReview,
  submitComplaint,
  getAllTrips,
  getTripCount,
  getDriverById,
  getAllDrivers,
  createDriver,
  clearLocationHistory,
  assignDriverToTrip,
  rejectTrip,
  updateTripBudget,
} = require('../models/queries');

const pool = require('../config/db');

const createOtp = () => String(Math.floor(100000 + Math.random() * 900000));

const sendOtpEmail = async (email, otp) => {
  const transporter = nodemailer.createTransport({
    service: 'gmail',
    auth: {
      user: process.env.EMAIL_USER,
      pass: process.env.EMAIL_PASS,
    },
  });

  await transporter.sendMail({
    from: process.env.EMAIL_USER,
    to: email,
    subject: 'Quick Delivery Password Reset OTP',
    html: `
      <h2>Password Reset OTP</h2>
      <p>Your OTP is:</p>
      <h1>${otp}</h1>
      <p>This OTP will expire in 10 minutes.</p>
    `,
  });
};

// =======================
// DRIVERS
// =======================

router.get('/drivers', async (req, res) => {
  try {
    const drivers = await getAllDrivers();

    res.json({
      success: true,
      drivers: drivers.map((driver) => ({
        id: driver.id,
        name: driver.name,
        phone: driver.phone,
        status: driver.status,
        total_trips: parseInt(driver.total_trips || 0, 10),
        completed_trips: parseInt(driver.completed_trips || 0, 10),
        total_reviews: parseInt(driver.total_reviews || 0, 10),
        average_rating: parseFloat(driver.average_rating || 0),
        created_at: driver.created_at,
        updated_at: driver.updated_at,
      })),
    });
  } catch (error) {
    console.error('Error fetching drivers:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/drivers', async (req, res) => {
  try {
    const { name, phone, status = 'offline' } = req.body;

    if (!name || !phone) {
      return res.status(400).json({
        error: 'Missing required fields: name and phone are required',
      });
    }

    const driver = await createDriver(name, phone, status);

    res.status(201).json({
      success: true,
      driver,
    });
  } catch (error) {
    console.error('Error creating driver:', error.message);

    if (error.code === '23505') {
      return res.status(409).json({
        error: 'A driver with this phone number already exists',
      });
    }

    res.status(500).json({ error: 'Internal server error' });
  }
});

// =======================
// CREATE ORDER
// =======================

router.post('/orders', async (req, res) => {
  try {
    const {
      order_type = 'pickup_drop',
      customer_name,
      customer_phone = null,
      pickup_address = null,
      destination_address = null,
      pickup_lat = null,
      pickup_lng = null,
      destination_lat = null,
      destination_lng = null,
      item_list = [],
      notes = null,
      budget_amount = null,
      payment_method = 'cash',
    } = req.body;

    if (!customer_name) {
      return res.status(400).json({ error: 'customer_name is required' });
    }

    if (!['shopping', 'pickup_drop', 'ride'].includes(order_type)) {
      return res.status(400).json({
        error: 'order_type must be shopping, pickup_drop, or ride',
      });
    }

    if (!['cash', 'jazzcash', 'easypaisa', 'card'].includes(payment_method)) {
      return res.status(400).json({
        error: 'payment_method must be cash, jazzcash, easypaisa, or card',
      });
    }

    if (
      (order_type === 'pickup_drop' || order_type === 'ride') &&
      (!pickup_address || !destination_address)
    ) {
      return res.status(400).json({
        error: 'pickup and destination are required',
      });
    }

    if (order_type === 'shopping' && (!Array.isArray(item_list) || item_list.length === 0)) {
      return res.status(400).json({
        error: 'item_list required for shopping order',
      });
    }

    const { v4: uuidv4 } = require('uuid');
    const tracking_id = uuidv4();

    const trip = await createOrder({
      order_type,
      customer_name,
      customer_phone,
      tracking_id,
      pickup_address,
      destination_address,
      pickup_lat,
      pickup_lng,
      destination_lat,
      destination_lng,
      item_list,
      notes,
      budget_amount,
      payment_method,
    });

    res.status(201).json({
      success: true,
      trip: {
        id: trip.id,
        trackingId: trip.tracking_id,
        tracking_id: trip.tracking_id,
        order_type: trip.order_type,
        customer_name: trip.customer_name,
        customer_phone: trip.customer_phone,
        pickup_address: trip.pickup_address,
        destination_address: trip.destination_address,
        pickup_lat: trip.pickup_lat,
        pickup_lng: trip.pickup_lng,
        destination_lat: trip.destination_lat,
        destination_lng: trip.destination_lng,
        item_list: trip.item_list || [],
        notes: trip.notes,
        budget_amount: trip.budget_amount,
        suggested_price: trip.suggested_price,
        final_price: trip.final_price,
        payment_method: trip.payment_method,
        payment_status: trip.payment_status,
        paid_amount: trip.paid_amount,
        status: trip.status,
        driver_id: trip.driver_id,
      },
    });
  } catch (error) {
    console.error('Error creating order:', error.message);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// =======================
// ASSIGN DRIVER
// =======================

router.put('/trips/:trip_id/assign-driver', async (req, res) => {
  try {
    const { trip_id } = req.params;
    const { driver_id } = req.body;

    if (!driver_id) {
      return res.status(400).json({ error: 'driver_id is required' });
    }

    const trip = await getTripById(trip_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    const driver = await getDriverById(driver_id);
    if (!driver) return res.status(400).json({ error: 'Driver not found' });

    if (trip.driver_id && Number(trip.driver_id) !== Number(driver_id)) {
      return res.status(400).json({
        error: 'Already assigned to another driver',
      });
    }

    const assignedTrip = await assignDriverToTrip(trip.id, driver_id);

    res.json({
      success: true,
      trip: assignedTrip,
    });
  } catch (error) {
    console.error('Assign driver error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// =======================
// REJECT / BUDGET UPDATE
// =======================

router.put('/trips/:trip_id/reject', async (req, res) => {
  try {
    const { trip_id } = req.params;

    const trip = await getTripById(trip_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    if (trip.status !== 'pending') {
      return res.status(400).json({ error: 'Only pending trips can be rejected' });
    }

    const rejectedTrip = await rejectTrip(trip.id);

    res.json({
      success: true,
      trip: rejectedTrip,
    });
  } catch (error) {
    console.error('Reject trip error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/trips/:trip_id/budget', async (req, res) => {
  try {
    const { trip_id } = req.params;
    const { budget_amount } = req.body;

    if (budget_amount === undefined || budget_amount === null) {
      return res.status(400).json({ error: 'budget_amount is required' });
    }

    const trip = await getTripById(trip_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    const updatedTrip = await updateTripBudget(trip.id, budget_amount);

    res.json({
      success: true,
      trip: updatedTrip,
    });
  } catch (error) {
    console.error('Update budget error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// =======================
// PAYMENT
// =======================

router.put('/trips/:trip_id/payment', async (req, res) => {
  try {
    const { trip_id } = req.params;
    const {
      payment_status,
      paid_amount = null,
      transaction_id = null,
      payment_method = null,
    } = req.body;

    if (!payment_status) {
      return res.status(400).json({ error: 'payment_status is required' });
    }

    const allowedStatuses = ['pending', 'paid', 'failed', 'cash_on_delivery', 'refunded'];
    if (!allowedStatuses.includes(String(payment_status).toLowerCase())) {
      return res.status(400).json({ error: 'Invalid payment_status' });
    }

    const trip = await updatePaymentStatus(trip_id, {
      payment_status,
      paid_amount,
      transaction_id,
      payment_method,
    });

    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    res.json({
      success: true,
      trip,
    });
  } catch (error) {
    console.error('Error updating payment:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// =======================
// REVIEW / COMPLAINT
// =======================

router.post('/trips/:trip_id/review', async (req, res) => {
  try {
    const { trip_id } = req.params;
    const { rating, review_text = null } = req.body;

    if (!rating) return res.status(400).json({ error: 'rating is required' });

    const numericRating = parseInt(rating, 10);
    if (numericRating < 1 || numericRating > 5) {
      return res.status(400).json({ error: 'rating must be between 1 and 5' });
    }

    const trip = await getTripById(trip_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    if (String(trip.status).toLowerCase() !== 'completed') {
      return res.status(400).json({
        error: 'Review can only be submitted after trip is completed',
      });
    }

    if (trip.has_review) {
      return res.status(409).json({ error: 'Review already submitted' });
    }

    const review = await submitReview({
      trip_id: trip.id,
      driver_id: trip.driver_id,
      rating: numericRating,
      review_text,
    });

    res.status(201).json({
      success: true,
      review,
    });
  } catch (error) {
    console.error('Error submitting review:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/trips/:trip_id/complaint', async (req, res) => {
  try {
    const { trip_id } = req.params;
    const { complaint_type = 'general', message } = req.body;

    if (!message || !String(message).trim()) {
      return res.status(400).json({ error: 'message is required' });
    }

    const trip = await getTripById(trip_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    const complaint = await submitComplaint({
      trip_id: trip.id,
      driver_id: trip.driver_id,
      customer_name: trip.customer_name,
      complaint_type,
      message,
    });

    res.status(201).json({
      success: true,
      complaint,
    });
  } catch (error) {
    console.error('Error submitting complaint:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// =======================
// TRACKING
// =======================

router.get('/track/:tracking_id', async (req, res) => {
  try {
    const { tracking_id } = req.params;

    const trip = await getTripByTrackingId(tracking_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    const latestLocation = await getLatestLocation(trip.id);

    res.json({
      trackingId: trip.tracking_id,
      tripId: trip.id,
      orderType: trip.order_type,
      driverId: trip.driver_id,
      driverName: trip.driver_name || 'Driver',
      customerName: trip.customer_name,
      customerPhone: trip.customer_phone,
      pickupAddress: trip.pickup_address,
      destinationAddress: trip.destination_address,
      itemList: Array.isArray(trip.item_list) ? trip.item_list : [],
      notes: trip.notes,
      budgetAmount: trip.budget_amount,
      suggestedPrice: trip.suggested_price,
      finalPrice: trip.final_price,
      paymentMethod: trip.payment_method,
      paymentStatus: trip.payment_status,
      paidAmount: trip.paid_amount,
      transactionId: trip.transaction_id,
      pickupLat: trip.pickup_lat,
      pickupLng: trip.pickup_lng,
      destinationLat: trip.destination_lat,
      destinationLng: trip.destination_lng,
      pickup_lat: trip.pickup_lat,
      pickup_lng: trip.pickup_lng,
      destination_lat: trip.destination_lat,
      destination_lng: trip.destination_lng,
      hasReview: !!trip.has_review,
      hasComplaint: !!trip.has_complaint,
      rating: trip.rating || null,
      status: trip.status,
      rejection_count: trip.rejection_count || 0,
      driverOfferAmount: trip.driver_offer_amount || null,
      driver_offer_amount: trip.driver_offer_amount || null,
      offerDriverName: trip.offer_driver_name || trip.driver_name || 'Driver',
      offer_driver_name: trip.offer_driver_name || trip.driver_name || 'Driver',
      negotiationStatus: trip.negotiation_status || 'open',
      locationHistory: Array.isArray(trip.location_history) ? trip.location_history : [],
      location: latestLocation
        ? {
            latitude: latestLocation.latitude,
            longitude: latestLocation.longitude,
            timestamp: latestLocation.created_at,
          }
        : null,
    });
  } catch (error) {
    console.error('Error fetching tracking data:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/track/:tracking_id/history', async (req, res) => {
  try {
    const { tracking_id } = req.params;
    const { limit = 50 } = req.query;

    const trip = await getTripByTrackingId(tracking_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    const locations = await getLocationHistory(trip.id, limit);

    res.json({
      trackingId: trip.tracking_id,
      tripId: trip.id,
      locations: locations.map((loc) => ({
        latitude: loc.latitude,
        longitude: loc.longitude,
        timestamp: loc.created_at,
      })),
    });
  } catch (error) {
    console.error('Error fetching location history:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// =======================
// ADMIN
// =======================

router.get('/trips', async (req, res) => {
  try {
    const { status, limit = 100, offset = 0 } = req.query;

    const parsedLimit = Math.min(parseInt(limit, 10) || 100, 1000);
    const parsedOffset = parseInt(offset, 10) || 0;

    if (parsedLimit < 1 || parsedOffset < 0) {
      return res.status(400).json({ error: 'Invalid limit or offset' });
    }

    const trips = await getAllTrips(status || null, parsedLimit, parsedOffset);
    const total = await getTripCount(status || null);

    res.json({
      success: true,
      trips: trips.map((trip) => ({
        id: trip.id,
        tracking_id: trip.tracking_id,
        order_type: trip.order_type,
        driver_id: trip.driver_id,
        driver_name: trip.driver_name || null,
        customer_name: trip.customer_name,
        customer_phone: trip.customer_phone,
        pickup_address: trip.pickup_address,
        destination_address: trip.destination_address,
        pickup_lat: trip.pickup_lat,
        pickup_lng: trip.pickup_lng,
        destination_lat: trip.destination_lat,
        destination_lng: trip.destination_lng,
        item_list: trip.item_list || [],
        notes: trip.notes,
        budget_amount: trip.budget_amount,
        suggested_price: trip.suggested_price,
        final_price: trip.final_price,
        payment_method: trip.payment_method,
        payment_status: trip.payment_status,
        paid_amount: trip.paid_amount,
        transaction_id: trip.transaction_id,
        has_review: !!trip.has_review,
        has_complaint: !!trip.has_complaint,
        rating: trip.rating || null,
        status: trip.status,
        created_at: trip.created_at,
        updated_at: trip.updated_at,
      })),
      total,
      limit: parsedLimit,
      offset: parsedOffset,
    });
  } catch (error) {
    console.error('Error fetching trips:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.get('/trips/:trip_id', async (req, res) => {
  try {
    const { trip_id } = req.params;
    const trip = await getTripById(trip_id);

    if (!trip) {
      return res.status(404).json({ error: `Trip with ID ${trip_id} not found` });
    }

    res.json({
      success: true,
      trip,
    });
  } catch (error) {
    console.error('Error fetching trip by ID:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/trips/:trip_id/status', async (req, res) => {
  try {
    const { trip_id } = req.params;
    const { status } = req.body;

    if (!status) return res.status(400).json({ error: 'Status is required' });

    const allowedStatuses = ['pending', 'active', 'in-progress', 'completed', 'cancelled'];
    if (!allowedStatuses.includes(String(status).toLowerCase())) {
      return res.status(400).json({ error: 'Invalid status' });
    }

    const trip = await updateTripStatus(trip_id, status);

    if (!trip) {
      return res.status(404).json({ error: `Trip with ID ${trip_id} not found` });
    }

    res.json({
      success: true,
      trip: {
        id: trip.id,
        trackingId: trip.tracking_id,
        tracking_id: trip.tracking_id,
        status: trip.status,
      },
    });
  } catch (error) {
    console.error('Error updating trip status:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/trips/:trip_id/clear-history', async (req, res) => {
  try {
    const { trip_id } = req.params;

    const trip = await getTripById(trip_id);
    if (!trip) {
      return res.status(404).json({ error: `Trip with ID ${trip_id} not found` });
    }

    await clearLocationHistory(trip.id);

    res.json({
      success: true,
      message: `Cleared location history for trip ${trip.id}`,
      tripId: trip.id,
    });
  } catch (error) {
    console.error('Error clearing location history:', error.message);
    res.status(500).json({
      error: 'Internal server error',
      details: error.message,
    });
  }
});

// =======================
// AUTH
// =======================

router.post('/auth/signup', async (req, res) => {
  try {
    const ADMIN_EMAIL = 'akbarali1512141@gmail.com';
    let { name, phone, email, password, role = 'customer' } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ error: 'name, email and password are required' });
    }

    if (email.trim().toLowerCase() === ADMIN_EMAIL) {
      role = 'admin';
    }

    if (!['customer', 'driver', 'admin'].includes(role)) {
      return res.status(400).json({ error: 'role must be customer or driver' });
    }

    const existing = await pool.query(
      'SELECT id FROM users WHERE email = $1 LIMIT 1',
      [email]
    );

    if (existing.rows.length > 0) {
      return res.status(409).json({ error: 'Email already exists' });
    }

    let driverId = null;

    if (role === 'driver') {
      const driver = await createDriver(name, phone || email, 'offline');
      driverId = driver.id;
    }

    const result = await pool.query(
      `
      INSERT INTO users (name, phone, email, password, role, driver_id)
      VALUES ($1, $2, $3, $4, $5, $6)
      RETURNING id, name, phone, email, role, driver_id, created_at
      `,
      [name, phone || null, email, password, role, driverId]
    );

    res.status(201).json({
      success: true,
      user: result.rows[0],
    });
  } catch (error) {
    console.error('Signup error:', error);
    res.status(500).json({ error: error.message || 'Internal server error' });
  }
});

router.post('/auth/login', async (req, res) => {
  try {
    const ADMIN_EMAIL = 'akbarali1512141@gmail.com';
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'email and password are required' });
    }

    const result = await pool.query(
      `
      SELECT id, name, phone, email, role, driver_id, created_at
      FROM users
      WHERE email = $1 AND password = $2
      LIMIT 1
      `,
      [email, password]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid email or password' });
    }

    const user = result.rows[0];
    if (email.trim().toLowerCase() === ADMIN_EMAIL) {
      user.role = 'admin';
    }

    res.json({
      success: true,
      user,
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.post('/auth/forgot-password', async (req, res) => {
  try {
    const { email } = req.body;

    if (!email) {
      return res.status(400).json({ error: 'email is required' });
    }

    const user = await pool.query(
      'SELECT id FROM users WHERE email = $1 LIMIT 1',
      [email]
    );

    if (user.rows.length === 0) {
      return res.status(404).json({ error: 'Email not found' });
    }

    const otp = createOtp();
    const expires = new Date(Date.now() + 10 * 60 * 1000);

    await pool.query(
      `
      UPDATE users
      SET reset_otp = $1,
          reset_otp_expires = $2
      WHERE email = $3
      `,
      [otp, expires, email]
    );

    await sendOtpEmail(email, otp);

    res.json({
      success: true,
      message: 'OTP sent to email',
    });
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({
      error: error.message || 'Failed to send OTP',
    });
  }
});

router.post('/auth/reset-password', async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;

    if (!email || !otp || !newPassword) {
      return res.status(400).json({
        error: 'email, otp and newPassword are required',
      });
    }

    const result = await pool.query(
      `
      SELECT id, reset_otp, reset_otp_expires
      FROM users
      WHERE email = $1
      LIMIT 1
      `,
      [email]
    );

    if (result.rows.length === 0) {
      return res.status(404).json({ error: 'Email not found' });
    }

    const user = result.rows[0];

    if (!user.reset_otp || user.reset_otp !== otp) {
      return res.status(400).json({ error: 'Invalid OTP' });
    }

    if (!user.reset_otp_expires || new Date(user.reset_otp_expires) < new Date()) {
      return res.status(400).json({ error: 'OTP expired' });
    }

    await pool.query(
      `
      UPDATE users
      SET password = $1,
          reset_otp = NULL,
          reset_otp_expires = NULL
      WHERE email = $2
      `,
      [newPassword, email]
    );

    res.json({
      success: true,
      message: 'Password reset successfully',
    });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// =======================
// NEGOTIATION / OFFERS
// =======================

router.put('/trips/:trip_id/driver-offer', async (req, res) => {
  try {
    const { trip_id } = req.params;
    const { driver_id, offer_amount } = req.body;

    if (!driver_id || !offer_amount) {
      return res.status(400).json({ error: 'driver_id and offer_amount are required' });
    }

    const trip = await getTripById(trip_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    if (String(trip.status).toLowerCase() !== 'pending') {
      return res.status(400).json({ error: 'Only pending trips can receive offers' });
    }

    const updated = await pool.query(
      `
      UPDATE trips
      SET
        driver_offer_amount = $1,
        offer_driver_id = $2,
        status = 'counter_offer',
        negotiation_status = 'driver_offer',
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $3
      RETURNING *
      `,
      [Number(offer_amount), Number(driver_id), trip.id]
    );

    res.json({
      success: true,
      trip: updated.rows[0],
    });
  } catch (error) {
    console.error('Driver offer error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/trips/:trip_id/customer-counter-offer', async (req, res) => {
  try {
    const { trip_id } = req.params;
    const { counter_amount } = req.body;

    if (!counter_amount) {
      return res.status(400).json({ error: 'counter_amount is required' });
    }

    const trip = await getTripById(trip_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    const updated = await pool.query(
      `
      UPDATE trips
      SET
        customer_counter_amount = $1,
        budget_amount = $1,
        negotiation_status = 'customer_counter',
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $2
      RETURNING *
      `,
      [Number(counter_amount), trip.id]
    );

    res.json({
      success: true,
      trip: updated.rows[0],
    });
  } catch (error) {
    console.error('Customer counter offer error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/trips/:trip_id/accept-driver-offer', async (req, res) => {
  try {
    const { trip_id } = req.params;

    const trip = await getTripById(trip_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    if (!trip.driver_offer_amount || !trip.offer_driver_id) {
      return res.status(400).json({ error: 'No driver offer found' });
    }

    const updated = await pool.query(
      `
      UPDATE trips
      SET
        final_price = driver_offer_amount,
        budget_amount = driver_offer_amount,
        driver_id = offer_driver_id,
        negotiation_status = 'accepted',
        status = 'pending',
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      RETURNING *
      `,
      [trip.id]
    );

    res.json({
      success: true,
      trip: updated.rows[0],
    });
  } catch (error) {
    console.error('Accept driver offer error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/trips/:trip_id/accept-customer-counter', async (req, res) => {
  try {
    const { trip_id } = req.params;
    const { driver_id } = req.body;

    if (!driver_id) {
      return res.status(400).json({ error: 'driver_id is required' });
    }

    const trip = await getTripById(trip_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    const finalAmount = trip.customer_counter_amount || trip.budget_amount || trip.suggested_price;

    const updated = await pool.query(
      `
      UPDATE trips
      SET
        final_price = $1,
        driver_id = $2,
        negotiation_status = 'accepted',
        status = 'active',
        accepted_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $3
      RETURNING *
      `,
      [Number(finalAmount), Number(driver_id), trip.id]
    );

    res.json({
      success: true,
      trip: updated.rows[0],
    });
  } catch (error) {
    console.error('Accept customer counter error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

router.put('/trips/:trip_id/close-negotiation', async (req, res) => {
  try {
    const { trip_id } = req.params;

    const trip = await getTripById(trip_id);
    if (!trip) return res.status(404).json({ error: 'Trip not found' });

    const updated = await pool.query(
      `
      UPDATE trips
      SET
        negotiation_status = 'closed',
        status = 'cancelled',
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1
      RETURNING *
      `,
      [trip.id]
    );

    res.json({
      success: true,
      trip: updated.rows[0],
    });
  } catch (error) {
    console.error('Close negotiation error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;