CREATE DATABASE IF NOT EXISTS clinic_db;
USE clinic_db;

CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  username VARCHAR(30) UNIQUE NOT NULL,
  password_hash CHAR(64) NOT NULL,
  role ENUM('ADMIN','RECEPTIONIST') NOT NULL
);

CREATE TABLE IF NOT EXISTS doctors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  specialization VARCHAR(60) NOT NULL,
  fee DECIMAL(8,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS patients (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(60) NOT NULL,
  age INT NOT NULL,
  gender VARCHAR(10) NOT NULL,
  phone VARCHAR(15) NOT NULL
);

CREATE TABLE IF NOT EXISTS appointments (
  id INT AUTO_INCREMENT PRIMARY KEY,
  patient_id INT NOT NULL,
  doctor_id INT NOT NULL,
  appt_date DATE NOT NULL,
  appt_time TIME NOT NULL,
  reason VARCHAR(120),
  status ENUM('SCHEDULED','COMPLETED','CANCELLED') NOT NULL DEFAULT 'SCHEDULED',
  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE,
  UNIQUE KEY uq_slot (doctor_id, appt_date, appt_time)
);

INSERT INTO doctors (name, specialization, fee)
SELECT 'Dr. Rao', 'General Physician', 300
WHERE NOT EXISTS (SELECT 1 FROM doctors WHERE name = 'Dr. Rao');

INSERT INTO doctors (name, specialization, fee)
SELECT 'Dr. Sharma', 'Cardiologist', 800
WHERE NOT EXISTS (SELECT 1 FROM doctors WHERE name = 'Dr. Sharma');

INSERT INTO doctors (name, specialization, fee)
SELECT 'Dr. Fatima', 'Dermatologist', 600
WHERE NOT EXISTS (SELECT 1 FROM doctors WHERE name = 'Dr. Fatima');

INSERT INTO patients (name, age, gender, phone)
SELECT 'Sample Patient A', 34, 'Male', '0000000001'
WHERE NOT EXISTS (SELECT 1 FROM patients WHERE phone = '0000000001');

INSERT INTO patients (name, age, gender, phone)
SELECT 'Sample Patient B', 28, 'Female', '0000000002'
WHERE NOT EXISTS (SELECT 1 FROM patients WHERE phone = '0000000002');

INSERT INTO patients (name, age, gender, phone)
SELECT 'Sample Patient C', 52, 'Other', '0000000003'
WHERE NOT EXISTS (SELECT 1 FROM patients WHERE phone = '0000000003');

INSERT INTO appointments (patient_id, doctor_id, appt_date, appt_time, reason, status)
SELECT p.id, d.id, '2026-11-05', '10:00:00', 'Fever', 'COMPLETED'
FROM patients p JOIN doctors d ON d.name = 'Dr. Rao'
WHERE p.phone = '0000000001'
  AND NOT EXISTS (
    SELECT 1 FROM appointments a
    WHERE a.doctor_id = d.id AND a.appt_date = '2026-11-05' AND a.appt_time = '10:00:00'
  );

INSERT INTO appointments (patient_id, doctor_id, appt_date, appt_time, reason, status)
SELECT p.id, d.id, '2026-11-06', '11:30:00', 'Skin rash', 'SCHEDULED'
FROM patients p JOIN doctors d ON d.name = 'Dr. Fatima'
WHERE p.phone = '0000000002'
  AND NOT EXISTS (
    SELECT 1 FROM appointments a
    WHERE a.doctor_id = d.id AND a.appt_date = '2026-11-06' AND a.appt_time = '11:30:00'
  );

INSERT INTO appointments (patient_id, doctor_id, appt_date, appt_time, reason, status)
SELECT p.id, d.id, '2026-11-06', '09:30:00', 'Chest pain check', 'SCHEDULED'
FROM patients p JOIN doctors d ON d.name = 'Dr. Sharma'
WHERE p.phone = '0000000003'
  AND NOT EXISTS (
    SELECT 1 FROM appointments a
    WHERE a.doctor_id = d.id AND a.appt_date = '2026-11-06' AND a.appt_time = '09:30:00'
  );

INSERT INTO appointments (patient_id, doctor_id, appt_date, appt_time, reason, status)
SELECT p.id, d.id, '2026-11-07', '12:00:00', 'Follow-up', 'CANCELLED'
FROM patients p JOIN doctors d ON d.name = 'Dr. Sharma'
WHERE p.phone = '0000000001'
  AND NOT EXISTS (
    SELECT 1 FROM appointments a
    WHERE a.doctor_id = d.id AND a.appt_date = '2026-11-07' AND a.appt_time = '12:00:00'
  );
