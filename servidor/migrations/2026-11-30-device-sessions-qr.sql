CREATE TABLE IF NOT EXISTS device_sessions (
  id VARCHAR(36) PRIMARY KEY,
  user_id VARCHAR(36) NOT NULL,
  device_type ENUM('android', 'pc', 'tv', 'web') NOT NULL,
  device_name VARCHAR(120) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_seen_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  revoked_at DATETIME NULL,
  location_latitude DECIMAL(4,2) NULL,
  location_longitude DECIMAL(5,2) NULL,
  location_updated_at DATETIME NULL,
  INDEX idx_device_sessions_user_created (user_id, created_at),
  INDEX idx_device_sessions_active (id, user_id, revoked_at),
  CONSTRAINT fk_device_sessions_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS qr_login_requests (
  request_id VARCHAR(36) PRIMARY KEY,
  secret_hash CHAR(64) NOT NULL,
  device_type ENUM('pc', 'tv') NOT NULL,
  device_name VARCHAR(120) NOT NULL,
  status ENUM('pending', 'approved', 'rejected', 'expired') NOT NULL DEFAULT 'pending',
  user_id VARCHAR(36) NULL,
  session_id VARCHAR(36) NULL,
  approval_auth_version INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at DATETIME NOT NULL,
  approved_at DATETIME NULL,
  rejected_at DATETIME NULL,
  token_delivered_at DATETIME NULL,
  INDEX idx_qr_login_expiry (status, expires_at),
  CONSTRAINT fk_qr_login_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_qr_login_session FOREIGN KEY (session_id) REFERENCES device_sessions(id) ON DELETE SET NULL
);
