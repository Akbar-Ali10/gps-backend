const pool = require('../config/db');

let coordinateColumnsReady = false;

const ensureTripCoordinateColumns = async () => {
  if (coordinateColumnsReady) return;

  await pool.query(`
    ALTER TABLE trips
    ADD COLUMN IF NOT EXISTS pickup_lat DECIMAL(10, 8),
    ADD COLUMN IF NOT EXISTS pickup_lng DECIMAL(11, 8),
    ADD COLUMN IF NOT EXISTS destination_lat DECIMAL(10, 8),
    ADD COLUMN IF NOT EXISTS destination_lng DECIMAL(11, 8);
  `);

  coordinateColumnsReady = true;
};

const roundMoney = (value) => {
  const num = Number(value || 0);
  return Math.round(num * 100) / 100;
};

const getSuggestedPrice = ({
  order_type,
  pickup_address,
  destination_address,
  item_list,
  budget_amount,
}) => {
  const budget = Number(budget_amount || 0);

  if (order_type === 'shopping') {
    const itemsCount = Array.isArray(item_list) ? item_list.length : 0;
    let price = 180 + itemsCount * 20;

    if (destination_address) price += 40;
    if (budget > 0 && budget < price) return roundMoney(budget);

    return roundMoney(price);
  }

  if (order_type === 'ride') {
    let price = 200;

    if (pickup_address) price += 30;
    if (destination_address) price += 50;
    if (budget > 0 && budget < price) return roundMoney(budget);

    return roundMoney(price);
  }

  let price = 150;

  if (pickup_address) price += 30;
  if (destination_address) price += 40;
  if (budget > 0 && budget < price) return roundMoney(budget);

  return roundMoney(price);
};

const queries = {
  getTripByTrackingId: async (trackingId) => {
    try {
      await ensureTripCoordinateColumns();

      const result = await pool.query(
        `
        SELECT
          t.*,
          d.name AS driver_name,
          d.phone AS driver_phone,
          od.name AS offer_driver_name,
          od.phone AS offer_driver_phone,
          EXISTS (
            SELECT 1 FROM reviews r WHERE r.trip_id = t.id
          ) AS has_review,
          EXISTS (
            SELECT 1 FROM complaints c WHERE c.trip_id = t.id
          ) AS has_complaint,
          (
            SELECT r.rating
            FROM reviews r
            WHERE r.trip_id = t.id
            ORDER BY r.created_at DESC
            LIMIT 1
          ) AS rating
        FROM trips t
        LEFT JOIN drivers d ON t.driver_id = d.id
        LEFT JOIN drivers od ON t.offer_driver_id = od.id
        WHERE t.tracking_id = $1
        `,
        [trackingId]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error fetching trip by tracking ID:', error);
      return null;
    }
  },

  getTripById: async (id) => {
    try {
      await ensureTripCoordinateColumns();

      const tripId = parseInt(id, 10);
      if (isNaN(tripId)) return null;

      const result = await pool.query(
        `
        SELECT
          t.*,
          d.name AS driver_name,
          d.phone AS driver_phone,
          od.name AS offer_driver_name,
          od.phone AS offer_driver_phone,
          EXISTS (
            SELECT 1 FROM reviews r WHERE r.trip_id = t.id
          ) AS has_review,
          EXISTS (
            SELECT 1 FROM complaints c WHERE c.trip_id = t.id
          ) AS has_complaint,
          (
            SELECT r.rating
            FROM reviews r
            WHERE r.trip_id = t.id
            ORDER BY r.created_at DESC
            LIMIT 1
          ) AS rating
        FROM trips t
        LEFT JOIN drivers d ON t.driver_id = d.id
        LEFT JOIN drivers od ON t.offer_driver_id = od.id
        WHERE t.id = $1
        `,
        [tripId]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error fetching trip by ID:', error);
      return null;
    }
  },

  createOrder: async ({
    order_type = 'pickup_drop',
    customer_name,
    customer_phone = null,
    tracking_id,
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
  }) => {
    try {
      await ensureTripCoordinateColumns();

      const normalizedOrderType =
        order_type === 'shopping'
          ? 'shopping'
          : order_type === 'ride'
          ? 'ride'
          : 'pickup_drop';

      const parsedBudget =
        budget_amount !== null && budget_amount !== undefined && budget_amount !== ''
          ? roundMoney(budget_amount)
          : null;

      const safeItemList = Array.isArray(item_list) ? item_list : [];

      const suggested_price = getSuggestedPrice({
        order_type: normalizedOrderType,
        pickup_address,
        destination_address,
        item_list: safeItemList,
        budget_amount: parsedBudget,
      });

      const initialPaymentStatus =
        payment_method === 'cash' ? 'cash_on_delivery' : 'pending';

      const result = await pool.query(
        `
        INSERT INTO trips (
          tracking_id,
          order_type,
          customer_name,
          customer_phone,
          driver_id,
          pickup_address,
          destination_address,
          pickup_lat,
          pickup_lng,
          destination_lat,
          destination_lng,
          item_list,
          notes,
          budget_amount,
          suggested_price,
          final_price,
          payment_method,
          payment_status,
          paid_amount,
          transaction_id,
          paid_at,
          status,
          negotiation_status,
          driver_offer_amount,
          offer_driver_id,
          customer_counter_amount
        )
        VALUES (
          $1, $2, $3, $4, NULL,
          $5, $6, $7, $8, $9, $10,
          $11::jsonb, $12,
          $13, $14, NULL,
          $15, $16, $17,
          NULL, NULL, $18,
          'open', NULL, NULL, NULL
        )
        RETURNING *
        `,
        [
          tracking_id,
          normalizedOrderType,
          customer_name,
          customer_phone,
          pickup_address,
          destination_address,
          pickup_lat,
          pickup_lng,
          destination_lat,
          destination_lng,
          JSON.stringify(safeItemList),
          notes,
          parsedBudget,
          suggested_price,
          payment_method,
          initialPaymentStatus,
          0,
          'pending',
        ]
      );

      return result.rows[0];
    } catch (error) {
      console.error('Error creating order:', error);
      throw error;
    }
  },

  updateTripStatus: async (id, status) => {
    try {
      const tripId = parseInt(id, 10);
      if (isNaN(tripId)) return null;

      const result = await pool.query(
        `
        UPDATE trips
        SET status = $1, updated_at = CURRENT_TIMESTAMP
        WHERE id = $2
        RETURNING *
        `,
        [status, tripId]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error updating trip status:', error);
      return null;
    }
  },

  updatePaymentStatus: async (tripId, paymentData) => {
    try {
      const parsedTripId = parseInt(tripId, 10);
      if (isNaN(parsedTripId)) return null;

      const paidAmount =
        paymentData.paid_amount !== null &&
        paymentData.paid_amount !== undefined &&
        paymentData.paid_amount !== ''
          ? roundMoney(paymentData.paid_amount)
          : 0;

      const result = await pool.query(
        `
        UPDATE trips
        SET
          payment_status = $1,
          paid_amount = $2,
          transaction_id = $3,
          payment_method = COALESCE($4, payment_method),
          paid_at = CASE
            WHEN $1 = 'paid' THEN CURRENT_TIMESTAMP
            ELSE paid_at
          END,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $5
        RETURNING *
        `,
        [
          paymentData.payment_status,
          paidAmount,
          paymentData.transaction_id || null,
          paymentData.payment_method || null,
          parsedTripId,
        ]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error updating payment status:', error);
      return null;
    }
  },

  assignDriverToTrip: async (tripId, driverId) => {
    try {
      const parsedTripId = parseInt(tripId, 10);
      const parsedDriverId = parseInt(driverId, 10);

      if (isNaN(parsedTripId) || isNaN(parsedDriverId)) return null;

      const result = await pool.query(
        `
        UPDATE trips
        SET
          driver_id = $1,
          negotiation_status = 'accepted',
          status = 'active',
          final_price = COALESCE(final_price, budget_amount, suggested_price),
          accepted_at = CURRENT_TIMESTAMP,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $2
        RETURNING *
        `,
        [parsedDriverId, parsedTripId]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error assigning driver:', error);
      return null;
    }
  },

  submitReview: async ({ trip_id, driver_id, rating, review_text = null }) => {
    try {
      const existing = await pool.query(
        `SELECT id FROM reviews WHERE trip_id = $1 LIMIT 1`,
        [trip_id]
      );

      if (existing.rows.length > 0) {
        throw new Error('Review already submitted for this trip');
      }

      const result = await pool.query(
        `
        INSERT INTO reviews (trip_id, driver_id, rating, review_text)
        VALUES ($1, $2, $3, $4)
        RETURNING *
        `,
        [trip_id, driver_id, rating, review_text]
      );

      return result.rows[0];
    } catch (error) {
      console.error('Error submitting review:', error);
      throw error;
    }
  },

  submitComplaint: async ({
    trip_id,
    driver_id,
    customer_name,
    complaint_type = 'general',
    message,
  }) => {
    try {
      const result = await pool.query(
        `
        INSERT INTO complaints (
          trip_id,
          driver_id,
          customer_name,
          complaint_type,
          message,
          status
        )
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *
        `,
        [trip_id, driver_id, customer_name, complaint_type, message, 'open']
      );

      return result.rows[0];
    } catch (error) {
      console.error('Error submitting complaint:', error);
      throw error;
    }
  },

  saveLocation: async (trip_id, latitude, longitude) => {
    const tripIdInt = parseInt(trip_id, 10);
    if (isNaN(tripIdInt)) {
      throw new Error('Invalid Trip ID format');
    }

    const normalizedLocation = {
      latitude: parseFloat(latitude),
      longitude: parseFloat(longitude),
      timestamp: new Date().toISOString(),
    };

    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const logResult = await client.query(
        `
        INSERT INTO location_logs (trip_id, latitude, longitude)
        VALUES ($1, $2, $3)
        RETURNING *
        `,
        [tripIdInt, normalizedLocation.latitude, normalizedLocation.longitude]
      );

      await client.query(
        `
        UPDATE trips
        SET location_history = COALESCE(location_history, '[]'::jsonb) || $1::jsonb,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $2
        `,
        [JSON.stringify(normalizedLocation), tripIdInt]
      );

      await client.query('COMMIT');
      return logResult.rows[0];
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  getDriverById: async (id) => {
    try {
      const driverId = parseInt(id, 10);
      if (isNaN(driverId)) return null;

      const result = await pool.query(
        'SELECT * FROM drivers WHERE id = $1',
        [driverId]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error fetching driver by ID:', error);
      return null;
    }
  },

  getAllDrivers: async () => {
    try {
      const result = await pool.query(
        `
        SELECT 
          d.*,
          (SELECT COUNT(*) FROM trips t WHERE t.driver_id = d.id) AS total_trips,
          (SELECT COUNT(*) FROM trips t WHERE t.driver_id = d.id AND t.status = 'completed') AS completed_trips,
          (SELECT COUNT(*) FROM reviews r WHERE r.driver_id = d.id) AS total_reviews,
          (SELECT ROUND(AVG(r.rating), 1) FROM reviews r WHERE r.driver_id = d.id) AS average_rating
        FROM drivers d
        ORDER BY d.id ASC
        `
      );

      return result.rows;
    } catch (error) {
      console.error('Error fetching all drivers:', error);
      return [];
    }
  },

  createDriver: async (name, phone, status = 'offline') => {
    try {
      const result = await pool.query(
        `
        INSERT INTO drivers (name, phone, status)
        VALUES ($1, $2, $3)
        RETURNING *
        `,
        [name, phone, status]
      );

      return result.rows[0];
    } catch (error) {
      console.error('Error creating driver:', error);
      throw error;
    }
  },

  getAllTrips: async (status = null, limit = 100, offset = 0) => {
    try {
      await ensureTripCoordinateColumns();

      let query = `
        SELECT
          t.*,
          d.name AS driver_name,
          d.phone AS driver_phone,
          od.name AS offer_driver_name,
          od.phone AS offer_driver_phone,
          EXISTS (
            SELECT 1 FROM reviews r WHERE r.trip_id = t.id
          ) AS has_review,
          EXISTS (
            SELECT 1 FROM complaints c WHERE c.trip_id = t.id
          ) AS has_complaint,
          (
            SELECT r.rating
            FROM reviews r
            WHERE r.trip_id = t.id
            ORDER BY r.created_at DESC
            LIMIT 1
          ) AS rating,
          (
            SELECT ll.latitude
            FROM location_logs ll
            WHERE ll.trip_id = t.id
            ORDER BY ll.created_at DESC
            LIMIT 1
          ) AS latest_latitude,
          (
            SELECT ll.longitude
            FROM location_logs ll
            WHERE ll.trip_id = t.id
            ORDER BY ll.created_at DESC
            LIMIT 1
          ) AS latest_longitude
        FROM trips t
        LEFT JOIN drivers d ON t.driver_id = d.id
        LEFT JOIN drivers od ON t.offer_driver_id = od.id
      `;

      const params = [];

      if (status) {
        query += ' WHERE t.status = $1';
        params.push(status);
      }

      query += ' ORDER BY t.created_at DESC';
      query += ` LIMIT $${params.length + 1}`;
      params.push(limit);
      query += ` OFFSET $${params.length + 1}`;
      params.push(offset);

      const result = await pool.query(query, params);
      return result.rows;
    } catch (error) {
      console.error('Error fetching all trips:', error);
      return [];
    }
  },

  getTripCount: async (status = null) => {
    try {
      let query = 'SELECT COUNT(*) AS count FROM trips';
      const params = [];

      if (status) {
        query += ' WHERE status = $1';
        params.push(status);
      }

      const result = await pool.query(query, params);
      return parseInt(result.rows[0].count, 10);
    } catch (error) {
      console.error('Error fetching trip count:', error);
      return 0;
    }
  },

  getLatestLocation: async (trip_id) => {
    try {
      const id = parseInt(trip_id, 10);
      if (isNaN(id)) return null;

      const result = await pool.query(
        `
        SELECT *
        FROM location_logs
        WHERE trip_id = $1
        ORDER BY created_at DESC
        LIMIT 1
        `,
        [id]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error fetching latest location:', error);
      return null;
    }
  },

  getLocationHistory: async (trip_id, limit = 50) => {
    try {
      const id = parseInt(trip_id, 10);
      const parsedLimit = parseInt(limit, 10);

      if (isNaN(id)) return [];
      if (isNaN(parsedLimit) || parsedLimit < 1) return [];

      const result = await pool.query(
        `
        SELECT latitude, longitude, created_at
        FROM location_logs
        WHERE trip_id = $1
        ORDER BY created_at ASC
        LIMIT $2
        `,
        [id, parsedLimit]
      );

      return result.rows;
    } catch (error) {
      console.error('Error fetching location history:', error);
      return [];
    }
  },

  clearLocationHistory: async (trip_id) => {
    const tripId = parseInt(trip_id, 10);
    if (isNaN(tripId)) {
      throw new Error('Invalid trip ID format');
    }

    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      await client.query('DELETE FROM location_logs WHERE trip_id = $1', [tripId]);

      await client.query(
        `
        UPDATE trips
        SET location_history = '[]'::jsonb,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        `,
        [tripId]
      );

      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  },

  rejectTrip: async (id) => {
    try {
      const tripId = parseInt(id, 10);
      if (isNaN(tripId)) return null;

      const result = await pool.query(
        `
        UPDATE trips
        SET
          rejection_count = COALESCE(rejection_count, 0) + 1,
          negotiation_status = CASE
            WHEN COALESCE(rejection_count, 0) + 1 >= 3 THEN 'closed'
            ELSE COALESCE(negotiation_status, 'open')
          END,
          status = CASE
            WHEN COALESCE(rejection_count, 0) + 1 >= 3 THEN 'cancelled'
            ELSE status
          END,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1
        RETURNING *
        `,
        [tripId]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error rejecting trip:', error);
      return null;
    }
  },

  updateTripBudget: async (id, budgetAmount) => {
    try {
      const tripId = parseInt(id, 10);
      if (isNaN(tripId)) return null;

      const parsedBudget = roundMoney(budgetAmount);

      const result = await pool.query(
        `
        UPDATE trips
        SET
          budget_amount = $1,
          customer_counter_amount = $1,
          rejection_count = 0,
          status = 'customer_countered',
          negotiation_status = 'customer_counter',
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $2
        RETURNING *
        `,
        [parsedBudget, tripId]
      );

      return result.rows[0] || null;
    } catch (error) {
      console.error('Error updating trip budget:', error);
      return null;
    }
  },
};

module.exports = queries;