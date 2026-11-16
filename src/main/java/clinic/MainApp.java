package clinic;

import clinic.Models.*;
import javafx.application.Application;
import javafx.beans.property.SimpleStringProperty;
import javafx.collections.FXCollections;
import javafx.collections.ObservableList;
import javafx.geometry.Insets;
import javafx.geometry.Pos;
import javafx.scene.Scene;
import javafx.scene.chart.BarChart;
import javafx.scene.chart.CategoryAxis;
import javafx.scene.chart.NumberAxis;
import javafx.scene.chart.XYChart;
import javafx.scene.control.*;
import javafx.scene.layout.*;
import javafx.stage.Stage;

import java.sql.SQLIntegrityConstraintViolationException;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.Map;
import java.util.function.Function;

public class MainApp extends Application {

    interface SqlTask { void run() throws Exception; }

    private Stage stage;
    private String currentUser, role;

    private final ObservableList<Appointment> appts = FXCollections.observableArrayList();
    private final ObservableList<Patient> patients = FXCollections.observableArrayList();
    private final ObservableList<Doctor> doctors = FXCollections.observableArrayList();

    private TableView<Appointment> apptTable;
    private TextField searchField;
    private ComboBox<String> statusFilter;
    private Label totalLbl, scheduledLbl, completedLbl, cancelledLbl, revenueLbl;
    private BarChart<String, Number> chart;

    @Override
    public void start(Stage s) {
        stage = s;
        stage.setTitle("Clinic Appointment Manager");
        showLogin();
        stage.show();
    }

    // ================= LOGIN SCREEN =================
    private void showLogin() {
        TextField userField = new TextField();
        userField.setPromptText("Username");
        PasswordField passField = new PasswordField();
        passField.setPromptText("Password");
        Label msg = new Label();
        msg.setStyle("-fx-text-fill: red;");
        Button loginBtn = new Button("Login");

        // EVENT HANDLING: button click and Enter key both trigger login
        Runnable doLogin = () -> {
            try {
                String r = Dao.login(userField.getText().trim(), passField.getText());
                if (r == null) { msg.setText("Invalid username or password"); return; }
                currentUser = userField.getText().trim();
                role = r;
                showMain();
            } catch (Exception e) { msg.setText("DB error: " + e.getMessage()); }
        };
        loginBtn.setOnAction(e -> doLogin.run());
        passField.setOnAction(e -> doLogin.run());

        Label title = new Label("Clinic Appointment Manager");
        title.setStyle("-fx-font-size: 22px; -fx-font-weight: bold;");
        VBox box = new VBox(12, title, userField, passField, loginBtn, msg);
        box.setAlignment(Pos.CENTER);
        box.setPadding(new Insets(30));
        box.setMaxWidth(300);
        StackPane root = new StackPane(box);
        stage.setScene(new Scene(root, 520, 380));
    }

    // ================= MAIN SCREEN =================
    private void showMain() {
        Label who = new Label("Logged in as: " + currentUser + " (" + role + ")");
        Button logout = new Button("Logout");
        logout.setOnAction(e -> showLogin());
        Region spacer = new Region();
        HBox.setHgrow(spacer, Priority.ALWAYS);
        HBox top = new HBox(10, who, spacer, logout);
        top.setPadding(new Insets(10));

        Tab t1 = new Tab("Appointments", buildAppointmentsPane());
        Tab t2 = new Tab("Patients", buildPatientsPane());
        t1.setClosable(false);
        t2.setClosable(false);
        TabPane tabs = new TabPane(t1, t2);

        if (role.equals("ADMIN")) {          // role-based access: dashboard only for admin
            Tab t3 = new Tab("Dashboard", buildDashboardPane());
            t3.setClosable(false);
            t3.setOnSelectionChanged(e -> { if (t3.isSelected()) loadStats(); });
            tabs.getTabs().add(t3);
        }

        BorderPane root = new BorderPane(tabs);
        root.setTop(top);
        stage.setScene(new Scene(root, 1000, 600));
        loadLookups();
        loadAppointments();
    }

    // ---------- Appointments tab ----------
    private VBox buildAppointmentsPane() {
        searchField = new TextField();
        searchField.setPromptText("Search patient or doctor...");
        statusFilter = new ComboBox<>(FXCollections.observableArrayList("ALL", "SCHEDULED", "COMPLETED", "CANCELLED"));
        statusFilter.setValue("ALL");

        // EVENT HANDLING: live search while typing, filter on selection
        searchField.setOnKeyReleased(e -> loadAppointments());
        statusFilter.setOnAction(e -> loadAppointments());

        apptTable = new TableView<>(appts);
        apptTable.getColumns().add(col("ID", (Appointment a) -> String.valueOf(a.id())));
        apptTable.getColumns().add(col("Patient", Appointment::patient));
        apptTable.getColumns().add(col("Doctor", Appointment::doctor));
        apptTable.getColumns().add(col("Date", Appointment::date));
        apptTable.getColumns().add(col("Time", Appointment::time));
        apptTable.getColumns().add(col("Reason", Appointment::reason));
        apptTable.getColumns().add(col("Status", Appointment::status));
        apptTable.getColumns().add(col("Fee", (Appointment a) -> String.valueOf(a.fee())));
        apptTable.setColumnResizePolicy(TableView.CONSTRAINED_RESIZE_POLICY_FLEX_LAST_COLUMN);
        VBox.setVgrow(apptTable, Priority.ALWAYS);

        // Booking form
        ComboBox<Patient> patientBox = new ComboBox<>(patients);
        patientBox.setPromptText("Patient");
        ComboBox<Doctor> doctorBox = new ComboBox<>(doctors);
        doctorBox.setPromptText("Doctor");
        DatePicker datePicker = new DatePicker(LocalDate.now());
        TextField timeField = new TextField();
        timeField.setPromptText("HH:mm");
        timeField.setPrefWidth(70);
        TextField reasonField = new TextField();
        reasonField.setPromptText("Reason");
        Button bookBtn = new Button("Book");

        bookBtn.setOnAction(e -> {
            if (patientBox.getValue() == null || doctorBox.getValue() == null
                    || datePicker.getValue() == null || timeField.getText().isBlank()) {
                error("Please select patient, doctor, date and time.");
                return;
            }
            LocalTime time;
            try { time = LocalTime.parse(timeField.getText().trim()); }
            catch (Exception ex) { error("Time must be in HH:mm format, e.g. 09:30"); return; }
            if (datePicker.getValue().isBefore(LocalDate.now())) { error("Date cannot be in the past."); return; }

            safe(() -> {
                Dao.book(patientBox.getValue().id(), doctorBox.getValue().id(),
                         datePicker.getValue(), time, reasonField.getText().trim());
                reasonField.clear();
                timeField.clear();
                info("Appointment booked!");
                loadAppointments();
            });
        });

        Button doneBtn = new Button("Mark Completed");
        Button cancelBtn = new Button("Cancel Appointment");
        Button deleteBtn = new Button("Delete");
        doneBtn.setOnAction(e -> changeStatus("COMPLETED"));
        cancelBtn.setOnAction(e -> changeStatus("CANCELLED"));
        deleteBtn.setOnAction(e -> {
            Appointment sel = apptTable.getSelectionModel().getSelectedItem();
            if (sel == null) { error("Select an appointment first."); return; }
            Alert a = new Alert(Alert.AlertType.CONFIRMATION, "Delete appointment #" + sel.id() + "?");
            a.showAndWait().ifPresent(b -> {
                if (b == ButtonType.OK) safe(() -> { Dao.delete(sel.id()); loadAppointments(); });
            });
        });
        deleteBtn.setDisable(!role.equals("ADMIN"));   // only admin can delete

        HBox filterRow = new HBox(10, new Label("Search:"), searchField, new Label("Status:"), statusFilter);
        HBox bookRow = new HBox(8, patientBox, doctorBox, datePicker, timeField, reasonField, bookBtn);
        HBox actionRow = new HBox(8, doneBtn, cancelBtn, deleteBtn);
        VBox pane = new VBox(10, filterRow, apptTable, new Label("New appointment:"), bookRow, actionRow);
        pane.setPadding(new Insets(10));
        return pane;
    }

    private void changeStatus(String status) {
        Appointment sel = apptTable.getSelectionModel().getSelectedItem();
        if (sel == null) { error("Select an appointment first."); return; }
        safe(() -> { Dao.updateStatus(sel.id(), status); loadAppointments(); });
    }

    // ---------- Patients tab ----------
    private VBox buildPatientsPane() {
        TextField name = new TextField();
        name.setPromptText("Name");
        TextField age = new TextField();
        age.setPromptText("Age");
        age.setPrefWidth(60);
        ComboBox<String> gender = new ComboBox<>(FXCollections.observableArrayList("Male", "Female", "Other"));
        gender.setPromptText("Gender");
        TextField phone = new TextField();
        phone.setPromptText("Phone (10 digits)");
        Button add = new Button("Add Patient");

        add.setOnAction(e -> {
            int ageVal;
            try { ageVal = Integer.parseInt(age.getText().trim()); }
            catch (NumberFormatException ex) { error("Age must be a number."); return; }
            if (name.getText().isBlank() || gender.getValue() == null) { error("Name and gender are required."); return; }
            if (!phone.getText().matches("\\d{10}")) { error("Phone must be exactly 10 digits."); return; }
            safe(() -> {
                Dao.addPatient(name.getText().trim(), ageVal, gender.getValue(), phone.getText().trim());
                name.clear(); age.clear(); phone.clear();
                loadLookups();
                info("Patient added.");
            });
        });

        TableView<Patient> table = new TableView<>(patients);
        table.getColumns().add(col("ID", (Patient p) -> String.valueOf(p.id())));
        table.getColumns().add(col("Name", Patient::name));
        table.getColumns().add(col("Age", (Patient p) -> String.valueOf(p.age())));
        table.getColumns().add(col("Gender", Patient::gender));
        table.getColumns().add(col("Phone", Patient::phone));
        table.setColumnResizePolicy(TableView.CONSTRAINED_RESIZE_POLICY_FLEX_LAST_COLUMN);
        VBox.setVgrow(table, Priority.ALWAYS);

        VBox pane = new VBox(10, new HBox(8, name, age, gender, phone, add), table);
        pane.setPadding(new Insets(10));
        return pane;
    }

    // ---------- Dashboard tab (admin) ----------
    private VBox buildDashboardPane() {
        totalLbl = new Label();
        scheduledLbl = new Label();
        completedLbl = new Label();
        cancelledLbl = new Label();
        revenueLbl = new Label();
        HBox stats = new HBox(30, totalLbl, scheduledLbl, completedLbl, cancelledLbl, revenueLbl);
        stats.setStyle("-fx-font-size: 15px; -fx-font-weight: bold;");

        chart = new BarChart<>(new CategoryAxis(), new NumberAxis());
        chart.setTitle("Appointments per Doctor");
        chart.setLegendVisible(false);
        VBox.setVgrow(chart, Priority.ALWAYS);

        VBox pane = new VBox(20, stats, chart);
        pane.setPadding(new Insets(20));
        return pane;
    }

    private void loadStats() {
        safe(() -> {
            Map<String, Integer> byStatus = Dao.countByStatus();
            int s = byStatus.getOrDefault("SCHEDULED", 0);
            int c = byStatus.getOrDefault("COMPLETED", 0);
            int x = byStatus.getOrDefault("CANCELLED", 0);
            totalLbl.setText("Total: " + (s + c + x));
            scheduledLbl.setText("Scheduled: " + s);
            completedLbl.setText("Completed: " + c);
            cancelledLbl.setText("Cancelled: " + x);
            revenueLbl.setText("Revenue: Rs. " + Dao.revenue());

            XYChart.Series<String, Number> series = new XYChart.Series<>();
            Dao.perDoctor().forEach((doc, n) -> series.getData().add(new XYChart.Data<>(doc, n)));
            chart.getData().setAll(series);
        });
    }

    // ---------- Data loading ----------
    private void loadAppointments() {
        safe(() -> appts.setAll(Dao.search(searchField.getText().trim(), statusFilter.getValue())));
    }

    private void loadLookups() {
        safe(() -> {
            patients.setAll(Dao.patients());
            doctors.setAll(Dao.doctors());
        });
    }

    // ---------- Helpers ----------
    private <S> TableColumn<S, String> col(String title, Function<S, String> getter) {
        TableColumn<S, String> c = new TableColumn<>(title);
        c.setCellValueFactory(cd -> new SimpleStringProperty(getter.apply(cd.getValue())));
        return c;
    }

    private void safe(SqlTask task) {
        try { task.run(); }
        catch (SQLIntegrityConstraintViolationException e) {
            error("That doctor already has an appointment at this date and time.");
        } catch (Exception e) { error(e.getMessage()); }
    }

    private void error(String m) { new Alert(Alert.AlertType.ERROR, m).showAndWait(); }
    private void info(String m)  { new Alert(Alert.AlertType.INFORMATION, m).showAndWait(); }

    public static void main(String[] args) { launch(args); }
}
