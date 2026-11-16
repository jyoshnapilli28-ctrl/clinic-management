package clinic;

/** Simple data holders (Java records) used by the UI. */
public class Models {
    public record Doctor(int id, String name, String specialization, double fee) {
        @Override public String toString() { return name + " (" + specialization + ")"; }
    }
    public record Patient(int id, String name, int age, String gender, String phone) {
        @Override public String toString() { return id + " - " + name; }
    }
    public record Appointment(int id, String patient, String doctor, String date,
                              String time, String reason, String status, double fee) { }
}
