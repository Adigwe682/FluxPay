// ── SHARED FLUXPAY EMAIL TEMPLATE ──
// One branded shell for every transactional email so they all look
// the same in the inbox. The only user-facing URL is the Netlify site.

const APP_URL = 'https://fluxpayng.netlify.app';
const APP_HOST = 'fluxpayng.netlify.app';

// Paragraph: body copy
const p = (html, extra = '') =>
    `<p style="margin:0 0 14px; font-size:15px; line-height:1.7; color:#c9d6da; ${extra}">${html}</p>`;

// Small muted note
const muted = (html) =>
    `<p style="margin:16px 0 0; font-size:13px; line-height:1.6; color:#7d9199;">${html}</p>`;

// Highlight box with a coloured left border
const box = (html, accent = '#00ff87') =>
    `<div style="background:#141d21; border-left:4px solid ${accent}; border-radius:8px; padding:16px 18px; margin:18px 0;">${html}</div>`;

// List item used inside a box
const li = (html, color = '#c9d6da') =>
    `<li style="margin:0 0 8px; font-size:14px; line-height:1.6; color:${color};">${html}</li>`;

// Full HTML document wrapped in the FluxPay dark shell.
//   heading  - big coloured headline
//   accent   - headline/button colour (default green)
//   content  - html built from p()/box()/muted()
//   cta      - { label, url } optional button
//   footer   - small print under the divider
function emailTemplate({ heading, content, cta, footer, accent = '#00ff87' }) {
    const ctaHtml = cta
        ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:26px 0 4px;">
               <tr>
                   <td style="background:${accent}; border-radius:8px;">
                       <a href="${cta.url || APP_URL}"
                          style="display:inline-block; padding:14px 26px; font-size:15px; font-weight:bold; color:#04120c; text-decoration:none; font-family:Arial,Helvetica,sans-serif;">
                           ${cta.label} &rarr;
                       </a>
                   </td>
               </tr>
           </table>`
        : '';

    return `<!DOCTYPE html>
<html>
<body style="margin:0; padding:0; background:#05080a; font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#05080a; padding:24px 10px;">
        <tr>
            <td align="center">
                <table role="presentation" width="600" cellpadding="0" cellspacing="0"
                       style="max-width:600px; width:100%; background:#0d1417; border:1px solid #1f2c31; border-radius:14px;">

                    <!-- Brand header -->
                    <tr>
                        <td style="padding:26px 30px 18px; border-bottom:1px solid #1f2c31;">
                            <div style="font-size:26px; font-weight:bold; letter-spacing:5px; color:#ffffff;">
                                FLUX<span style="color:#00ff87;">PAY</span>
                            </div>
                        </td>
                    </tr>

                    <!-- Body -->
                    <tr>
                        <td style="padding:26px 30px 8px;">
                            <h1 style="margin:0 0 18px; font-size:22px; line-height:1.4; color:${accent};">${heading}</h1>
                            ${content}
                            ${ctaHtml}
                        </td>
                    </tr>

                    <!-- Footer -->
                    <tr>
                        <td style="padding:20px 30px 26px; border-top:1px solid #1f2c31; margin-top:18px;">
                            ${footer ? `<p style="margin:0 0 8px; font-size:12px; line-height:1.6; color:#6b7f86;">${footer}</p>` : ''}
                            <p style="margin:0; font-size:12px; color:#6b7f86;">
                                FluxPay &middot;
                                <a href="${APP_URL}" style="color:#00ff87; text-decoration:none;">${APP_HOST}</a>
                            </p>
                        </td>
                    </tr>

                </table>
            </td>
        </tr>
    </table>
</body>
</html>`;
}

module.exports = { emailTemplate, p, box, li, muted, APP_URL };
