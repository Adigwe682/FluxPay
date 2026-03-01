// ── SHARED UTILITY: TOAST NOTIFICATION ──
// Used across login, register, dashboard and admin pages
function showToast(message, type = 'info') {
    const icons = { success: '✓', error: '✕', info: 'ℹ' };
    const container = document.getElementById('toastContainer');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `custom-toast toast-${type}`;
    toast.innerHTML = `
        <span style="font-size:16px; flex-shrink:0;">${icons[type] || icons.info}</span>
        <span>${message}</span>
    `;
    container.appendChild(toast);
    setTimeout(() => toast.classList.add('show'), 50);
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 500);
    }, 4000);
}

// ── SHARED UTILITY: LOGOUT ──
function logout() {
    localStorage.clear();
    window.location.href = '/login';
}

// ── SHARED UTILITY: AUTH HEADER ──
function authHeaders() {
    return {
        'Authorization': `Bearer ${localStorage.getItem('token')}`,
        'Content-Type': 'application/json'
    };
}

// ── SHARED UTILITY: FORMAT CURRENCY ──
function formatAmount(amount) {
    return (amount || 0).toLocaleString(undefined, {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

// ── SHARED UTILITY: FORMAT DATE ──
function formatDate(dateStr) {
    return new Date(dateStr).toLocaleDateString(undefined, {
        year: 'numeric',
        month: 'short',
        day: 'numeric'
    });
}

// ── AUTH GUARD ──
// Call this on any protected page to redirect if not logged in
function requireAuth() {
    if (!localStorage.getItem('token')) {
        window.location.href = '/login';
        return false;
    }
    return true;
}