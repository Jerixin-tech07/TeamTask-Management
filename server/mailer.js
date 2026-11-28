const nodemailer = require('nodemailer');

const emailInboxMemory = [];

let transporter = null;
let isDevMode = true;
let smtpSetupState = 'not_initialized';
let smtpSetupError = null;

async function setupTransporter() {
  const isEnabled = process.env.SMTP_ENABLED?.trim().toLowerCase() === 'true';
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.replace(/\s/g, '');

  if (!isEnabled) {
    transporter = null;
    isDevMode = true;
    smtpSetupState = 'disabled';
    smtpSetupError = null;
    console.warn('[MAILER] SMTP delivery is disabled. Set SMTP_ENABLED=true in the deployment environment.');
    return;
  }

  if (!smtpUser || !smtpPass) {
    transporter = null;
    isDevMode = true;
    smtpSetupState = 'credentials_missing';
    smtpSetupError = null;
    console.error('[MAILER] SMTP is enabled, but SMTP_USER or SMTP_PASS is missing.');
    return;
  }

  try {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST?.trim() || 'smtp.gmail.com',
      port: parseInt(process.env.SMTP_PORT || '587', 10),
      secure: process.env.SMTP_SECURE?.trim().toLowerCase() === 'true',
      auth: {
        user: smtpUser,
        pass: smtpPass
      }
    });
    await transporter.verify();
    isDevMode = false;
    smtpSetupState = 'verified';
    smtpSetupError = null;
    console.log('[MAILER] Real SMTP transporter verified successfully.');
  } catch (err) {
    transporter = null;
    isDevMode = true;
    smtpSetupState = 'verification_failed';
    smtpSetupError = {
      code: err.code || null,
      responseCode: err.responseCode || null,
      message: err.message || 'SMTP verification failed.'
    };
    console.error('[MAILER] SMTP verification failed:', smtpSetupError);
  }
}

function getMailerStatus() {
  return {
    isConfigured: !isDevMode && !!transporter,
    enabled: process.env.SMTP_ENABLED?.trim().toLowerCase() === 'true',
    credentialsPresent: !!process.env.SMTP_USER?.trim() && !!process.env.SMTP_PASS?.trim(),
    setupState: smtpSetupState,
    setupError: smtpSetupError ? {
      code: smtpSetupError.code,
      responseCode: smtpSetupError.responseCode
    } : null,
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER || null,
    from: process.env.SMTP_FROM || '"Team Task" <jerisonge0@gmail.com>'
  };
}

async function sendMail({ to, subject, html, text }) {
  const mailRecord = {
    id: 'mail_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7),
    to,
    from: process.env.SMTP_FROM || '"Team Task" <jerisonge0@gmail.com>',
    subject,
    html,
    text: text || html.replace(/<[^>]*>/g, ''),
    sentAt: new Date().toISOString()
  };

  emailInboxMemory.unshift(mailRecord);
  if (emailInboxMemory.length > 50) emailInboxMemory.pop();

  if (transporter && !isDevMode) {
    try {
      const info = await transporter.sendMail({
        from: mailRecord.from,
        to,
        subject,
        html,
        text: mailRecord.text
      });
      console.log(`[MAILER] Sent real email to ${to}: ${subject} (MessageId: ${info.messageId})`);
      return { success: true, realEmailDelivered: true, messageId: info.messageId };
    } catch (err) {
      console.error(`[MAILER] Error sending email via SMTP to ${to}:`, err.message);
      return { success: false, realEmailDelivered: false, error: err.message };
    }
  } else {
    console.log(`\n================== [SMTP NOT CONFIGURED] ==================`);
    console.log(`Notice: SMTP credentials are not configured in .env.`);
    console.log(`TO: ${to}`);
    console.log(`SUBJECT: ${subject}`);
    console.log(`DATE: ${mailRecord.sentAt}`);
    console.log(`PREVIEW: ${mailRecord.text.substring(0, 160)}...`);
    console.log(`Configure SMTP_USER & SMTP_PASS in .env to deliver real emails.`);
    console.log(`===========================================================\n`);
    return {
      success: true,
      realEmailDelivered: false,
      devMode: true,
      needsSmtpConfig: true,
      message: 'Email saved to database and dev inspector. Real SMTP dispatch requires SMTP_USER and SMTP_PASS in .env.'
    };
  }
}

async function sendEmailSafely(emailPromise, context) {
  try {
    const result = await emailPromise;
    if (!result?.realEmailDelivered) {
      console.error(`[MAILER] ${context} was not delivered. SMTP state: ${smtpSetupState}.`);
    }
    return result;
  } catch (err) {
    console.error(`[MAILER] ${context} failed:`, err.message);
    return { success: false, realEmailDelivered: false, error: err.message };
  }
}

// Predefined Email Templates
async function sendOtpEmail(toEmail, otpCode) {
  const html = `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%); padding: 32px 24px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 24px; font-weight: 700; letter-spacing: -0.5px;">Team Task Manager</h1>
        <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">Email Verification Code</p>
      </div>
      <div style="padding: 32px 28px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 16px; margin-top: 0;">Hello,</p>
        <p style="font-size: 15px; color: #475569;">Thank you for registering on the Team Task Management platform. Please use the verification code below to confirm your email address and activate your account:</p>
        <div style="text-align: center; margin: 28px 0;">
          <div style="display: inline-block; background: #f1f5f9; border: 2px dashed #6366f1; border-radius: 12px; padding: 16px 36px;">
            <span style="font-size: 32px; font-weight: 800; letter-spacing: 6px; color: #4338ca; font-family: monospace;">${otpCode}</span>
          </div>
          <p style="font-size: 12px; color: #64748b; margin-top: 10px;">This code expires in <strong>10 minutes</strong>. Do not share it with anyone.</p>
        </div>
        <p style="font-size: 14px; color: #64748b; border-top: 1px solid #e2e8f0; padding-top: 20px; margin-bottom: 0;">
          If you did not request this verification code, please ignore this email or contact support at <a href="mailto:jerisonge0@gmail.com" style="color: #6366f1; text-decoration: underline;">jerisonge0@gmail.com</a>.
        </p>
      </div>
    </div>
  `;
  return sendMail({
    to: toEmail,
    subject: `[${otpCode}] Your Team Task Manager Verification Code`,
    html
  });
}

async function sendWelcomeEmail(toEmail, userName) {
  const html = `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #10b981 0%, #059669 100%); padding: 32px 24px; text-align: center; color: #ffffff;">
        <h1 style="margin: 0; font-size: 24px; font-weight: 700;">Welcome to the Team, ${userName}! 🎉</h1>
        <p style="margin: 8px 0 0; opacity: 0.9; font-size: 14px;">Your account is verified and ready</p>
      </div>
      <div style="padding: 32px 28px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 15px; color: #334155;">Hello <strong>${userName}</strong>,</p>
        <p style="font-size: 15px; color: #475569;">Your account on the Team Task Management Website has been successfully verified and activated.</p>
        <div style="background: #f8fafc; border-left: 4px solid #10b981; padding: 16px; border-radius: 6px; margin: 20px 0;">
          <p style="margin: 0; font-size: 14px; font-weight: 600; color: #0f172a;">What you can do now:</p>
          <ul style="margin: 8px 0 0; padding-left: 20px; font-size: 14px; color: #475569;">
            <li>View tasks assigned to you on your personal dashboard</li>
            <li>Update your task progress (Pending, In Progress, Completed)</li>
            <li>Upload completed work documents and proof of completion</li>
            <li>Directly message the Administrator for doubts or guidance</li>
          </ul>
        </div>
        <p style="font-size: 14px; color: #64748b;">Log in anytime to check your assigned workload and collaborate with the team.</p>
      </div>
    </div>
  `;
  return sendMail({
    to: toEmail,
    subject: `Welcome to Team Task Management, ${userName}!`,
    html
  });
}

async function sendAdminNewUserAlert(adminEmail, newUser) {
  const html = `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
      <div style="background: #1e293b; padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 20px;">New Team Member Registered</h2>
      </div>
      <div style="padding: 24px; color: #334155;">
        <p style="margin-top: 0;">A new user has completed email verification and registered on the platform:</p>
        <table style="width: 100%; border-collapse: collapse; margin: 16px 0;">
          <tr>
            <td style="padding: 8px; font-weight: 600; color: #64748b; width: 30%;">Name:</td>
            <td style="padding: 8px; font-weight: 600; color: #0f172a;">${newUser.name}</td>
          </tr>
          <tr>
            <td style="padding: 8px; font-weight: 600; color: #64748b;">Email:</td>
            <td style="padding: 8px; color: #0f172a;">${newUser.email}</td>
          </tr>
          <tr>
            <td style="padding: 8px; font-weight: 600; color: #64748b;">Department:</td>
            <td style="padding: 8px; color: #0f172a;">${newUser.department || 'General'}</td>
          </tr>
          <tr>
            <td style="padding: 8px; font-weight: 600; color: #64748b;">Registered At:</td>
            <td style="padding: 8px; color: #0f172a;">${new Date().toLocaleString()}</td>
          </tr>
        </table>
        <p style="margin-bottom: 0; font-size: 14px; color: #64748b;">You can assign tasks to this user from the Admin Dashboard.</p>
      </div>
    </div>
  `;
  return sendMail({
    to: adminEmail,
    subject: `[Admin Alert] New User Registered: ${newUser.name} (${newUser.email})`,
    html
  });
}

async function sendTaskAssignedEmail(userEmail, userName, task) {
  const html = `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden;">
      <div style="background: linear-gradient(135deg, #6366f1 0%, #4f46e5 100%); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 20px;">New Task Assigned to You</h2>
      </div>
      <div style="padding: 24px; color: #334155;">
        <p style="margin-top: 0;">Hello <strong>${userName}</strong>,</p>
        <p>The Admin has assigned a new task to you:</p>
        <div style="background: #f8fafc; border-left: 4px solid #6366f1; padding: 16px; border-radius: 6px; margin: 16px 0;">
          <h3 style="margin: 0 0 8px; color: #1e293b; font-size: 17px;">${task.title}</h3>
          <p style="margin: 0 0 12px; color: #475569; font-size: 14px;">${task.description || 'No description provided.'}</p>
          <div style="font-size: 13px; color: #64748b;">
            <span><strong>Priority:</strong> <span style="text-transform: uppercase;">${task.priority}</span></span> &bull; 
            <span><strong>Deadline:</strong> ${task.deadline ? new Date(task.deadline).toLocaleDateString() : 'No deadline'}</span>
          </div>
        </div>
        <p style="margin-bottom: 0; font-size: 14px; color: #64748b;">Please log in to your dashboard to review details and begin work.</p>
      </div>
    </div>
  `;
  return sendMail({
    to: userEmail,
    subject: `[Task Assigned] ${task.title}`,
    html
  });
}

async function sendLoginNotificationEmail(userEmail, userName, ip, userAgent) {
  const html = `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; max-width: 560px; margin: 0 auto; background: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.05);">
      <div style="background: linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%); padding: 24px; text-align: center; color: #ffffff;">
        <h2 style="margin: 0; font-size: 20px;">New Login Detected</h2>
        <p style="margin: 6px 0 0; opacity: 0.9; font-size: 13px;">Team Task Management Security</p>
      </div>
      <div style="padding: 24px 28px; color: #1e293b; line-height: 1.6;">
        <p style="font-size: 15px; margin-top: 0;">Hello <strong>${userName}</strong>,</p>
        <p style="font-size: 14px; color: #475569;">You have successfully logged in to your account. Here are the details of this session:</p>
        <div style="background: #f8fafc; border-left: 4px solid #3b82f6; padding: 14px; border-radius: 6px; margin: 18px 0; font-size: 13px;">
          <p style="margin: 0 0 6px;"><strong>Time:</strong> ${new Date().toLocaleString()}</p>
          <p style="margin: 0 0 6px;"><strong>IP Address:</strong> ${ip || '127.0.0.1'}</p>
          <p style="margin: 0;"><strong>Device / Browser:</strong> ${userAgent || 'Web Browser'}</p>
        </div>
        <p style="font-size: 12px; color: #64748b; margin-bottom: 0;">
          If this was not you, please contact support at <a href="mailto:jerisonge0@gmail.com" style="color: #3b82f6; text-decoration: underline;">jerisonge0@gmail.com</a> immediately.
        </p>
      </div>
    </div>
  `;
  return sendMail({
    to: userEmail,
    subject: `[Security Notice] New Login to Your Account - TeamTask`,
    html
  });
}

async function sendMessageEmail(userEmail, userName, message) {
  const appUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:auto;color:#334155">
      <h2 style="color:#4f46e5">New Team Task Message</h2>
      <p>Hello <strong>${userName}</strong>,</p>
      <p><strong>${message.senderName}</strong> sent you a message:</p>
      <blockquote style="border-left:4px solid #6366f1;margin:16px 0;padding:12px;background:#f8fafc">${message.content || 'A file attachment was sent.'}</blockquote>
      <p><a href="${appUrl}/chat" style="display:inline-block;padding:10px 16px;background:#4f46e5;color:#fff;text-decoration:none;border-radius:8px">Open Chat</a></p>
    </div>`;
  return sendMail({ to: userEmail, subject: `[New Message] ${message.senderName}`, html });
}

async function sendActivityEmail(userEmail, userName, activity) {
  const appUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const link = activity.link ? `${appUrl}${activity.link}` : `${appUrl}/tasks`;
  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:auto;color:#334155">
      <h2 style="color:#4f46e5">${activity.title}</h2>
      <p>Hello <strong>${userName}</strong>,</p>
      <p>${activity.message}</p>
      <p><a href="${link}" style="display:inline-block;padding:10px 16px;background:#4f46e5;color:#fff;text-decoration:none;border-radius:8px">View in Team Task</a></p>
    </div>`;
  return sendMail({ to: userEmail, subject: `[Team Activity] ${activity.title}`, html });
}

async function sendSubmissionEmail(adminEmail, submission) {
  const appUrl = (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
  const html = `
    <div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:auto;color:#334155">
      <h2 style="color:#4f46e5">New Work Submission</h2>
      <p><strong>${submission.userName}</strong> submitted <strong>${submission.fileName}</strong> for "${submission.taskTitle}".</p>
      ${submission.notes ? `<p>Notes: ${submission.notes}</p>` : ''}
      <p><a href="${appUrl}/tasks" style="display:inline-block;padding:10px 16px;background:#4f46e5;color:#fff;text-decoration:none;border-radius:8px">Review Submissions</a></p>
    </div>`;
  return sendMail({ to: adminEmail, subject: `[Submission] ${submission.taskTitle} - ${submission.userName}`, html });
}

function getRecentEmails() {
  return emailInboxMemory;
}

module.exports = {
  setupTransporter,
  sendMail,
  sendOtpEmail,
  sendWelcomeEmail,
  sendAdminNewUserAlert,
  sendTaskAssignedEmail,
  sendLoginNotificationEmail,
  sendMessageEmail,
  sendActivityEmail,
  sendSubmissionEmail,
  sendEmailSafely,
  getRecentEmails,
  getMailerStatus
};
