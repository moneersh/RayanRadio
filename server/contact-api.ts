import { createServer } from "http";
import nodemailer from "nodemailer";
import { URL } from "url";

interface ContactFormData {
  category: string;
  name: string;
  email: string;
  phone?: string;
  message: string;
  timestamp: string;
}

// Email configuration
const createEmailTransporter = () => {
  // Titan Email SMTP configuration optimized for rayanfm.net domain
  const config = {
    host: process.env.SMTP_HOST || "smtp.titan.email",
    port: parseInt(process.env.SMTP_PORT || "587"),
    secure: process.env.SMTP_SECURE === "true" || false, // true for 465, false for other ports
    auth: {
      user: process.env.SMTP_USER || "admin@rayanfm.net",
      pass: process.env.SMTP_PASS || "your-titan-password",
    },
    tls: {
      // Enable STARTTLS
      rejectUnauthorized: process.env.NODE_ENV === "production",
      minVersion: "TLSv1.2",
    },
    // Connection settings for better reliability
    connectionTimeout: 60000, // 60 seconds
    greetingTimeout: 30000, // 30 seconds
    socketTimeout: 75000, // 75 seconds
  };

  return nodemailer.createTransporter(config);
};

const sendEmail = async (formData: ContactFormData): Promise<boolean> => {
  try {
    const transporter = createEmailTransporter();

    // Create category subject mapping
    const categorySubjects = {
      general: "General Inquiry",
      career: "Career Opportunity Inquiry",
      support: "Technical Support Request",
    };

    const subject = `[Rayan Radio] ${categorySubjects[formData.category as keyof typeof categorySubjects] || "Contact Form"}`;

    // HTML email template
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

    // Plain text version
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

// Simple HTTP server for handling contact form submissions
const createContactServer = (port: number = 3001) => {
  const server = createServer(async (req, res) => {
    // Enable CORS
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");

    // Handle preflight requests
    if (req.method === "OPTIONS") {
      res.writeHead(200);
      res.end();
      return;
    }

    // Parse URL
    const parsedUrl = new URL(req.url!, `http://localhost:${port}`);

    if (req.method === "POST" && parsedUrl.pathname === "/api/contact") {
      let body = "";

      req.on("data", (chunk) => {
        body += chunk.toString();
      });

      req.on("end", async () => {
        try {
          const formData: ContactFormData = JSON.parse(body);

          // Validate required fields
          if (
            !formData.category ||
            !formData.name ||
            !formData.email ||
            !formData.message
          ) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Missing required fields" }));
            return;
          }

          // Validate email format
          const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
          if (!emailRegex.test(formData.email)) {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Invalid email format" }));
            return;
          }

          // Send email
          const success = await sendEmail(formData);

          if (success) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ message: "Email sent successfully" }));
          } else {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "Failed to send email" }));
          }
        } catch (error) {
          console.error("Request processing error:", error);
          res.writeHead(500, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Internal server error" }));
        }
      });
    } else {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Not found" }));
    }
  });

  return server;
};

export { createContactServer, sendEmail };

// If this file is run directly, start the server
if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createContactServer(3001);
  server.listen(3001, () => {
    console.log("Contact API server running on http://localhost:3001");
    console.log("Environment variables needed:");
    console.log("  SMTP_HOST - SMTP server host (default: smtp.gmail.com)");
    console.log("  SMTP_PORT - SMTP server port (default: 587)");
    console.log("  SMTP_USER - SMTP username/email");
    console.log("  SMTP_PASS - SMTP password/app password");
  });
}
