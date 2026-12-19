// ── SHARED: SEND EMAIL VIA BREVO HTTP API (plain fetch) ──
// Throws on failure — callers decide whether that should break the
// request (password reset) or just get logged (welcome/approval notes).
async function sendEmail({ to, subject, html, fromName = 'FluxPay' }) {
    const response = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
            'api-key': process.env.BREVO_API_KEY
        },
        body: JSON.stringify({
            sender: { name: fromName, email: process.env.EMAIL_USER },
            to: [{ email: to }],
            subject: subject,
            htmlContent: html
        })
    });

    if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || 'Brevo API error');
    }

    return response.json();
}

module.exports = sendEmail;
