const nodemailer = require("nodemailer");

// Email configuration for contact form
const createEmailTransporter = () => {
  const config = {
    host: process.env.SMTP_HOST || "smtp.titan.email",
    port: parseInt(process.env.SMTP_PORT || "587"),
    secure: process.env.SMTP_SECURE === "true" || false,
    auth: {
      user: process.env.SMTP_USER || "admin@rayanfm.net",
      pass: process.env.SMTP_PASS || "102030@Abc#",
    },
    tls: {
      rejectUnauthorized: process.env.NODE_ENV === "production",
      minVersion: "TLSv1.2",
    },
    connectionTimeout: 60000,
    greetingTimeout: 30000,
    socketTimeout: 75000,
  };

  return nodemailer.createTransporter(config);
};

const sendContactEmail = async (formData) => {
  try {
    const transporter = createEmailTransporter();

    const categorySubjects = {
      general: "General Inquiry",
      career: "Career Opportunity Inquiry",
      support: "Technical Support Request",
    };

    const subject = `[Rayan Radio] ${categorySubjects[formData.category] || "Contact Form"}`;

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8">
        <style>
          body { font-family: Arial, sans-serif; line-height: 1.6; color: #333; }
          .container { max-width: 600px; margin: 0 auto; padding: 20px; }
          .header { background: linear-gradient(135deg, #7256ff 0%, #6366f1 100%); color: white; padding: 20px; border-radius: 8px 8px 0 0; }
          .content { background: #f9fafb; padding: 30px; border-radius: 0 0 8px 8px; }
          .field { margin-bottom: 20px; }
          .label { font-weight: bold; color: #4b5563; display: block; margin-bottom: 5px; }
          .value { background: white; padding: 10px; border-radius: 4px; border: 1px solid #e5e7eb; }
          .category-badge { 
            display: inline-block; 
            background: #7256ff; 
            color: white; 
            padding: 5px 15px; 
            border-radius: 20px; 
            font-size: 12px; 
            text-transform: uppercase; 
            letter-spacing: 1px;
          }
          .footer { text-align: center; margin-top: 20px; color: #6b7280; font-size: 14px; }
        </style>
      </head>
      <body>
        <div class="container">
          <div class="header">
            <h1 style="margin: 0; font-size: 24px;">🎵 Rayan Radio Contact Form</h1>
            <p style="margin: 5px 0 0 0; opacity: 0.9;">New message received</p>
          </div>
          <div class="content">
            <div class="field">
              <span class="label">Category:</span>
              <span class="category-badge">${formData.category.toUpperCase()}</span>
            </div>
            
            <div class="field">
              <span class="label">Name:</span>
              <div class="value">${formData.name}</div>
            </div>
            
            <div class="field">
              <span class="label">Email:</span>
              <div class="value"><a href="mailto:${formData.email}">${formData.email}</a></div>
            </div>
            
            ${
              formData.phone
                ? `
            <div class="field">
              <span class="label">Phone:</span>
              <div class="value"><a href="tel:${formData.phone}">${formData.phone}</a></div>
            </div>
            `
                : ""
            }
            
            <div class="field">
              <span class="label">Message:</span>
              <div class="value" style="white-space: pre-wrap;">${formData.message}</div>
            </div>
            
            <div class="field">
              <span class="label">Submitted:</span>
              <div class="value">${new Date(formData.timestamp).toLocaleString()}</div>
            </div>
          </div>
          <div class="footer">
            <p>This message was sent from the Rayan Radio contact form.<br>
            Please reply directly to <strong>${formData.email}</strong></p>
          </div>
        </div>
      </body>
      </html>
    `;

    const textContent = `
Rayan Radio Contact Form - New Message

Category: ${formData.category.toUpperCase()}
Name: ${formData.name}
Email: ${formData.email}
${formData.phone ? `Phone: ${formData.phone}` : ""}

Message:
${formData.message}

Submitted: ${new Date(formData.timestamp).toLocaleString()}

Please reply directly to ${formData.email}
    `.trim();

    const mailOptions = {
      from: `"Rayan Radio Contact Form" <${process.env.SMTP_USER || "admin@rayanfm.net"}>`,
      to: "platforms@rayanfm.net",
      replyTo: `"${formData.name}" <${formData.email}>`,
      subject: subject,
      text: textContent,
      html: htmlContent,
      headers: {
        "X-Mailer": "Rayan Radio Contact System",
        "X-Priority": "3",
        "X-MSMail-Priority": "Normal",
      },
    };

    await transporter.sendMail(mailOptions);
    return true;
  } catch (error) {
    console.error("Email sending error:", error);
    return false;
  }
};

// Netlify function handler
exports.handler = async (event, context) => {
  // Set CORS headers
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };

  // Handle preflight request
  if (event.httpMethod === "OPTIONS") {
    return {
      statusCode: 200,
      headers,
      body: "",
    };
  }

  // Only allow POST requests
  if (event.httpMethod !== "POST") {
    return {
      statusCode: 405,
      headers,
      body: JSON.stringify({ error: "Method not allowed" }),
    };
  }

  try {
    const formData = JSON.parse(event.body);

    // Validate required fields
    if (
      !formData.category ||
      !formData.name ||
      !formData.email ||
      !formData.message
    ) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: "Missing required fields" }),
      };
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(formData.email)) {
      return {
        statusCode: 400,
        headers,
        body: JSON.stringify({ error: "Invalid email format" }),
      };
    }

    // Send email
    const success = await sendContactEmail(formData);

    if (success) {
      return {
        statusCode: 200,
        headers,
        body: JSON.stringify({ message: "Email sent successfully" }),
      };
    } else {
      return {
        statusCode: 500,
        headers,
        body: JSON.stringify({ error: "Failed to send email" }),
      };
    }
  } catch (error) {
    console.error("Request processing error:", error);
    return {
      statusCode: 500,
      headers,
      body: JSON.stringify({ error: "Internal server error" }),
    };
  }
};
