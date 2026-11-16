// Global state
let currentUser = null;
let authToken = localStorage.getItem('clinic_token');
let doctorsList = [];
let patientsList = [];
let searchDebounceTimer = null;

// DOM Elements
const loginView = document.getElementById('login-view');
const mainView = document.getElementById('main-view');
const loginForm = document.getElementById('login-form');
const loginError = document.getElementById('login-error');
const userBadge = document.getElementById('user-badge');
const logoutBtn = document.getElementById('logout-btn');
const dashboardTab = document.getElementById('dashboard-tab');
const toastEl = document.getElementById('toast');

// Initialize
document.addEventListener('DOMContentLoaded', () => {
  // Set min date for booking to today
  const today = getUtcDateString();
  const bookDateInput = document.getElementById('book-date');
  if (bookDateInput) {
    bookDateInput.min = today;
    bookDateInput.value = today;
  }

  // Setup tab switching
  document.querySelectorAll('.nav-tab').forEach(tabBtn => {
    tabBtn.addEventListener('click', () => {
      const tabName = tabBtn.dataset.tab;
      switchTab(tabName);
    });
  });

  // Setup Live Search and Filter
  const searchInput = document.getElementById('search-input');
  const statusFilter = document.getElementById('status-filter');

  searchInput.addEventListener('input', () => {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(loadAppointments, 250);
  });

  statusFilter.addEventListener('change', loadAppointments);

  // Setup Forms
  loginForm.addEventListener('submit', handleLogin);
  document.getElementById('book-form').addEventListener('submit', handleBookAppointment);
  document.getElementById('add-patient-form').addEventListener('submit', handleAddPatient);
  logoutBtn.addEventListener('click', handleLogout);

  // Check saved session
  if (authToken) {
    checkSession();
  } else {
    showLoginView();
  }
});

// Notification Toast
function showToast(message, type = 'info') {
  toastEl.textContent = message;
  toastEl.className = 'toast';
  if (type === 'error') toastEl.classList.add('toast-error');
  if (type === 'success') toastEl.classList.add('toast-success');
  toastEl.classList.remove('hidden');

  clearTimeout(toastEl._timer);
  toastEl._timer = setTimeout(() => {
    toastEl.classList.add('hidden');
  }, 3500);
}

// API Helper
async function api(path, options = {}) {
  const headers = options.headers || {};
  if (authToken) {
    headers['Authorization'] = `Bearer ${authToken}`;
  }
  if (options.body && typeof options.body === 'object') {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(options.body);
  }
  options.headers = headers;

  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Server request failed');
  }
  return data;
}

// Session validation
async function checkSession() {
  try {
    const data = await api('/api/me');
    currentUser = data.user;
    showMainView();
  } catch (err) {
    clearSession();
  }
}

// Views
function showLoginView() {
  loginView.classList.remove('hidden');
  mainView.classList.add('hidden');
  currentUser = null;
}

function showMainView() {
  loginView.classList.add('hidden');
  mainView.classList.remove('hidden');

  userBadge.textContent = `Logged in as: ${currentUser.username} (${currentUser.role})`;

  // Admin vs Receptionist permissions
  if (currentUser.role === 'ADMIN') {
    dashboardTab.classList.remove('hidden');
  } else {
    dashboardTab.classList.add('hidden');
  }

  // Load initial data
  loadLookups();
  loadAppointments();
}

function switchTab(tabName) {
  document.querySelectorAll('.nav-tab').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));

  const activeBtn = document.querySelector(`.nav-tab[data-tab="${tabName}"]`);
  const activePane = document.getElementById(`pane-${tabName}`);

  if (activeBtn) activeBtn.classList.add('active');
  if (activePane) activePane.classList.add('active');

  if (tabName === 'dashboard') {
    loadDashboard();
  } else if (tabName === 'appointments') {
    loadAppointments();
  } else if (tabName === 'patients') {
    loadPatients();
  }
}

// Auth handlers
async function handleLogin(e) {
  e.preventDefault();
  loginError.classList.add('hidden');
  const user = document.getElementById('login-username').value.trim();
  const pass = document.getElementById('login-password').value;

  try {
    const data = await api('/api/login', {
      method: 'POST',
      body: { username: user, password: pass }
    });

    authToken = data.token;
    localStorage.setItem('clinic_token', authToken);
    currentUser = data.user;
    showMainView();
  } catch (err) {
    loginError.textContent = err.message || 'Invalid username or password';
    loginError.classList.remove('hidden');
  }
}

async function handleLogout() {
  if (authToken) {
    try {
      await api('/api/logout', { method: 'POST' });
    } catch (err) {
      showToast(`Could not revoke session on server: ${err.message}`, 'error');
    }
  }
  clearSession();
}

function clearSession() {
  authToken = null;
  currentUser = null;
  localStorage.removeItem('clinic_token');
  showLoginView();
}

// Data loaders
async function loadLookups() {
  try {
    const [docData, patData] = await Promise.all([
      api('/api/doctors'),
      api('/api/patients')
    ]);

    doctorsList = docData.doctors || [];
    patientsList = patData.patients || [];

    // Populate Booking Dropdowns
    const patientSelect = document.getElementById('book-patient');
    patientSelect.innerHTML = '<option value="">Select Patient</option>' +
      patientsList.map(p => `<option value="${p.id}">${p.id} - ${escapeHtml(p.name)}</option>`).join('');

    const doctorSelect = document.getElementById('book-doctor');
    doctorSelect.innerHTML = '<option value="">Select Doctor</option>' +
      doctorsList.map(d => `<option value="${d.id}">${escapeHtml(d.name)} (${escapeHtml(d.specialization)} - Rs. ${d.fee})</option>`).join('');

    renderPatientsTable(patientsList);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function loadAppointments() {
  const keyword = document.getElementById('search-input').value.trim();
  const status = document.getElementById('status-filter').value;

  try {
    const query = new URLSearchParams({ search: keyword, status }).toString();
    const data = await api(`/api/appointments?${query}`);
    renderAppointmentsTable(data.appointments || []);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderAppointmentsTable(appts) {
  const tbody = document.getElementById('appts-tbody');
  if (appts.length === 0) {
    tbody.innerHTML = `<tr><td colspan="9" style="text-align: center; color: #64748b; padding: 30px;">No appointments found.</td></tr>`;
    return;
  }

  tbody.innerHTML = appts.map(a => {
    const statusClass = a.status.toLowerCase();
    const isAdmin = currentUser && currentUser.role === 'ADMIN';

    return `
      <tr>
        <td><strong>#${a.id}</strong></td>
        <td><strong>${escapeHtml(a.patient)}</strong></td>
        <td>${escapeHtml(a.doctor)}</td>
        <td>${a.date}</td>
        <td>${a.time}</td>
        <td>${escapeHtml(a.reason || '-')}</td>
        <td><span class="badge badge-${statusClass}">${a.status}</span></td>
        <td>Rs. ${a.fee}</td>
        <td>
          <div class="actions-cell">
            ${a.status !== 'COMPLETED' ? `
              <button class="btn btn-sm btn-success" title="Mark Completed" onclick="changeStatus(${a.id}, 'COMPLETED')">Done</button>
            ` : ''}
            ${a.status !== 'CANCELLED' ? `
              <button class="btn btn-sm btn-warning" title="Cancel Appointment" onclick="changeStatus(${a.id}, 'CANCELLED')">Cancel</button>
            ` : ''}
            ${isAdmin ? `
              <button class="btn btn-sm btn-danger" title="Delete Appointment" onclick="deleteAppointment(${a.id})">Delete</button>
            ` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

window.changeStatus = async function(id, status) {
  try {
    await api(`/api/appointments/${id}/status`, {
      method: 'PATCH',
      body: { status }
    });
    showToast(`Appointment #${id} updated to ${status}`, 'success');
    loadAppointments();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

window.deleteAppointment = async function(id) {
  if (!confirm(`Are you sure you want to delete appointment #${id}?`)) return;
  try {
    await api(`/api/appointments/${id}`, { method: 'DELETE' });
    showToast(`Appointment #${id} deleted`, 'success');
    loadAppointments();
  } catch (err) {
    showToast(err.message, 'error');
  }
};

async function handleBookAppointment(e) {
  e.preventDefault();
  const patientId = parseInt(document.getElementById('book-patient').value, 10);
  const doctorId = parseInt(document.getElementById('book-doctor').value, 10);
  const date = document.getElementById('book-date').value;
  const time = document.getElementById('book-time').value;
  const reason = document.getElementById('book-reason').value;

  try {
    await api('/api/appointments', {
      method: 'POST',
      body: { patientId, doctorId, date, time, reason }
    });
    showToast('Appointment booked successfully!', 'success');
    document.getElementById('book-reason').value = '';
    document.getElementById('book-time').value = '';
    loadAppointments();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Patients
async function loadPatients() {
  try {
    const data = await api('/api/patients');
    patientsList = data.patients || [];
    renderPatientsTable(patientsList);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderPatientsTable(patients) {
  const tbody = document.getElementById('patients-tbody');
  if (patients.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color: #64748b; padding: 30px;">No patients added yet.</td></tr>`;
    return;
  }

  tbody.innerHTML = patients.map(p => `
    <tr>
      <td><strong>#${p.id}</strong></td>
      <td><strong>${escapeHtml(p.name)}</strong></td>
      <td>${p.age}</td>
      <td>${escapeHtml(p.gender)}</td>
      <td>${escapeHtml(p.phone)}</td>
    </tr>
  `).join('');
}

async function handleAddPatient(e) {
  e.preventDefault();
  const name = document.getElementById('patient-name').value;
  const age = document.getElementById('patient-age').value;
  const gender = document.getElementById('patient-gender').value;
  const phone = document.getElementById('patient-phone').value;

  try {
    await api('/api/patients', {
      method: 'POST',
      body: { name, age, gender, phone }
    });
    showToast('Patient added successfully!', 'success');
    document.getElementById('add-patient-form').reset();
    await loadLookups();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// Dashboard (Admin)
async function loadDashboard() {
  try {
    const data = await api('/api/dashboard');
    document.getElementById('stat-total').textContent = data.total;
    document.getElementById('stat-scheduled').textContent = data.scheduled;
    document.getElementById('stat-completed').textContent = data.completed;
    document.getElementById('stat-cancelled').textContent = data.cancelled;
    document.getElementById('stat-revenue').textContent = `Rs. ${data.revenue.toLocaleString()}`;

    // Render bar chart
    renderDoctorChart(data.perDoctor || []);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderDoctorChart(doctors) {
  const container = document.getElementById('doctor-bars');
  if (!doctors || doctors.length === 0) {
    container.innerHTML = '<p style="color: #64748b;">No doctor data available.</p>';
    return;
  }

  const maxVal = Math.max(...doctors.map(d => d.count), 1);

  container.innerHTML = doctors.map(d => {
    const percent = Math.round((d.count / maxVal) * 100);
    return `
      <div class="bar-row">
        <div class="bar-header">
          <span>${escapeHtml(d.name)}</span>
          <span style="color: var(--text-muted); font-size: 12px;">${d.count} appointment${d.count === 1 ? '' : 's'}</span>
        </div>
        <div class="bar-track">
          <div class="bar-fill" style="width: ${Math.max(percent, 8)}%;">
            ${d.count > 0 ? d.count : ''}
          </div>
        </div>
      </div>
    `;
  }).join('');
}

// Utility
function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getUtcDateString(date = new Date()) {
  return date.toISOString().slice(0, 10);
}
