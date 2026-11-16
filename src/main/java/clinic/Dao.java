package clinic;

import clinic.Models.*;
import java.sql.*;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.*;

/** Data Access Object: every SQL statement lives here, none in the UI. */
public class Dao {

    /** Returns the role (ADMIN / RECEPTIONIST) or null if login fails. */
    public static String login(String user, String pass) throws SQLException {
        String sql = "SELECT role FROM users WHERE username=? AND password_hash=SHA2(?,256)";
        try (Connection c = Db.get(); PreparedStatement ps = c.prepareStatement(sql)) {
            ps.setString(1, user);
            ps.setString(2, pass);
            try (ResultSet rs = ps.executeQuery()) {
                return rs.next() ? rs.getString(1) : null;
            }
        }
    }

    public static List<Doctor> doctors() throws SQLException {
        List<Doctor> list = new ArrayList<>();
        try (Connection c = Db.get(); Statement st = c.createStatement();
             ResultSet rs = st.executeQuery("SELECT id,name,specialization,fee FROM doctors ORDER BY name")) {
            while (rs.next())
                list.add(new Doctor(rs.getInt(1), rs.getString(2), rs.getString(3), rs.getDouble(4)));
        }
        return list;
    }

    public static List<Patient> patients() throws SQLException {
        List<Patient> list = new ArrayList<>();
        try (Connection c = Db.get(); Statement st = c.createStatement();
             ResultSet rs = st.executeQuery("SELECT id,name,age,gender,phone FROM patients ORDER BY name")) {
            while (rs.next())
                list.add(new Patient(rs.getInt(1), rs.getString(2), rs.getInt(3),
                                     rs.getString(4), rs.getString(5)));
        }
        return list;
    }

    public static void addPatient(String name, int age, String gender, String phone) throws SQLException {
        String sql = "INSERT INTO patients(name,age,gender,phone) VALUES(?,?,?,?)";
        try (Connection c = Db.get(); PreparedStatement ps = c.prepareStatement(sql)) {
            ps.setString(1, name);
            ps.setInt(2, age);
            ps.setString(3, gender);
            ps.setString(4, phone);
            ps.executeUpdate();
        }
    }

    /** Throws SQLIntegrityConstraintViolationException if the doctor's slot is already taken. */
    public static void book(int patientId, int doctorId, LocalDate date, LocalTime time, String reason)
            throws SQLException {
        String sql = "INSERT INTO appointments(patient_id,doctor_id,appt_date,appt_time,reason) VALUES(?,?,?,?,?)";
        try (Connection c = Db.get(); PreparedStatement ps = c.prepareStatement(sql)) {
            ps.setInt(1, patientId);
            ps.setInt(2, doctorId);
            ps.setDate(3, java.sql.Date.valueOf(date));
            ps.setTime(4, Time.valueOf(time));
            ps.setString(5, reason);
            ps.executeUpdate();
        }
    }

    /** JOIN across 3 tables with search + status filter. */
    public static List<Appointment> search(String keyword, String status) throws SQLException {
        String sql = """
            SELECT a.id, p.name, d.name, a.appt_date, a.appt_time, a.reason, a.status, d.fee
            FROM appointments a
            JOIN patients p ON a.patient_id = p.id
            JOIN doctors  d ON a.doctor_id  = d.id
            WHERE (p.name LIKE ? OR d.name LIKE ?)
              AND (? = 'ALL' OR a.status = ?)
            ORDER BY a.appt_date, a.appt_time
            """;
        List<Appointment> list = new ArrayList<>();
        try (Connection c = Db.get(); PreparedStatement ps = c.prepareStatement(sql)) {
            String like = "%" + keyword + "%";
            ps.setString(1, like);
            ps.setString(2, like);
            ps.setString(3, status);
            ps.setString(4, status);
            try (ResultSet rs = ps.executeQuery()) {
                while (rs.next())
                    list.add(new Appointment(rs.getInt(1), rs.getString(2), rs.getString(3),
                            rs.getString(4), rs.getString(5).substring(0, 5),
                            rs.getString(6), rs.getString(7), rs.getDouble(8)));
            }
        }
        return list;
    }

    public static void updateStatus(int id, String status) throws SQLException {
        try (Connection c = Db.get();
             PreparedStatement ps = c.prepareStatement("UPDATE appointments SET status=? WHERE id=?")) {
            ps.setString(1, status);
            ps.setInt(2, id);
            ps.executeUpdate();
        }
    }

    public static void delete(int id) throws SQLException {
        try (Connection c = Db.get();
             PreparedStatement ps = c.prepareStatement("DELETE FROM appointments WHERE id=?")) {
            ps.setInt(1, id);
            ps.executeUpdate();
        }
    }

    // ---------- Aggregates for the dashboard ----------

    public static Map<String, Integer> countByStatus() throws SQLException {
        return twoColumnMap("SELECT status, COUNT(*) FROM appointments GROUP BY status");
    }

    public static Map<String, Integer> perDoctor() throws SQLException {
        return twoColumnMap("""
            SELECT d.name, COUNT(a.id) FROM doctors d
            LEFT JOIN appointments a ON a.doctor_id = d.id
            GROUP BY d.id, d.name
            """);
    }

    public static double revenue() throws SQLException {
        String sql = """
            SELECT COALESCE(SUM(d.fee),0) FROM appointments a
            JOIN doctors d ON a.doctor_id = d.id WHERE a.status='COMPLETED'
            """;
        try (Connection c = Db.get(); Statement st = c.createStatement(); ResultSet rs = st.executeQuery(sql)) {
            return rs.next() ? rs.getDouble(1) : 0;
        }
    }

    private static Map<String, Integer> twoColumnMap(String sql) throws SQLException {
        Map<String, Integer> map = new LinkedHashMap<>();
        try (Connection c = Db.get(); Statement st = c.createStatement(); ResultSet rs = st.executeQuery(sql)) {
            while (rs.next()) map.put(rs.getString(1), rs.getInt(2));
        }
        return map;
    }
}
