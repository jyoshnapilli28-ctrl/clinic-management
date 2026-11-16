package clinic;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;

/** Single place that knows how to connect to MySQL (JDBC). */
public class Db {
    private static final String URL = System.getenv().getOrDefault(
            "CLINIC_DB_URL", "jdbc:mysql://localhost:3306/clinic_db");
    private static final String USER = System.getenv().getOrDefault("CLINIC_DB_USER", "root");
    private static final String PASS = System.getenv().getOrDefault("CLINIC_DB_PASSWORD", "");

    public static Connection get() throws SQLException {
        return DriverManager.getConnection(URL, USER, PASS);
    }
}
