CREATE DATABASE delivery_tracker;

\c delivery_tracker;

CREATE TABLE drivers (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  phone VARCHAR(20) UNIQUE NOT NULL,
  status VARCHAR(50) DEFAULT 'offline',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE trips (
  id SERIAL PRIMARY KEY,
  tracking_id VARCHAR(255) UNIQUE NOT NULL,

  order_type VARCHAR(50) NOT NULL DEFAULT 'pickup_drop',

  customer_name VARCHAR(100) NOT NULL,
  customer_phone VARCHAR(20),

  driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL,

  pickup_address TEXT,
  destination_address TEXT,

  item_list JSONB DEFAULT '[]'::jsonb,
  notes TEXT,

  budget_amount NUMERIC(10, 2),
  suggested_price NUMERIC(10, 2),
  final_price NUMERIC(10, 2),

  status VARCHAR(50) DEFAULT 'pending',
  location_history JSONB DEFAULT '[]'::jsonb,

  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE location_logs (
  id SERIAL PRIMARY KEY,
  trip_id INTEGER NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  latitude DECIMAL(10, 8) NOT NULL,
  longitude DECIMAL(11, 8) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  phone VARCHAR(20) UNIQUE,
  email VARCHAR(150) UNIQUE,
  password VARCHAR(255) NOT NULL,
  role VARCHAR(30) NOT NULL CHECK (role IN ('customer', 'driver', 'admin')),
  driver_id INTEGER REFERENCES drivers(id) ON DELETE SET NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX idx_trips_driver_id ON trips(driver_id);
CREATE INDEX idx_trips_tracking_id ON trips(tracking_id);
CREATE INDEX idx_trips_order_type ON trips(order_type);
CREATE INDEX idx_trips_status ON trips(status);
CREATE INDEX idx_location_logs_trip_id ON location_logs(trip_id);
CREATE INDEX idx_location_logs_created_at ON location_logs(created_at);