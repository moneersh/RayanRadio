#!/usr/bin/env node

/**
 * Standalone Contact API Server for Development
 * Runs on port 3001 to handle contact form submissions
 */

import { createServer } from "http";
import nodemailer from "nodemailer";
import { URL } from "url";
import dotenv from "dotenv";

// Load environment variables
dotenv.config();

// Email configuration for contact form
const createEmailTransporter = () => {
  const config = {
    host: process.env.SMTP_HOST || "smtp.titan.email",
    port: parseInt(process.env.SMTP_PORT || "587"),
    secure: process.env.SMTP_SECURE === "true" || false,
    auth: {
      user: process.env.SMTP_USER || "admin@rayanfm.net",
      pass: process.env.SMTP_PASS || "your-titan-password",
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

const createContactServer = (port = 3001) => {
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
    const parsedUrl = new URL(req.url, `http://localhost:${port}`);

    if (req.method === "POST" && parsedUrl.pathname === "/api/contact") {
      let body = "";

      req.on("data", (chunk) => {
        body += chunk.toString();
      });

      req.on("end", async () => {
        try {
          const formData = JSON.parse(body);

          // Validate required fields
          if (
            !formData.category ||
            !formData.name ||
            !formData.email ||
            !formData.message
          ) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Missing required fields" }));
            return;
          }

          // Validate email format
          const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
          if (!emailRegex.test(formData.email)) {
            res.statusCode = 400;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Invalid email format" }));
            return;
          }

          // Send email
          const success = await sendContactEmail(formData);

          if (success) {
            res.statusCode = 200;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ message: "Email sent successfully" }));
          } else {
            res.statusCode = 500;
            res.setHeader("Content-Type", "application/json");
            res.end(JSON.stringify({ error: "Failed to send email" }));
          }
        } catch (error) {
          console.error("Request processing error:", error);
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: "Internal server error" }));
        }
      });
    } else {
      res.statusCode = 404;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ error: "Not found" }));
    }
  });

  return server;
};

const PORT = process.env.CONTACT_API_PORT || 3001;

// Create and start the contact server
const server = createContactServer(PORT);

server.listen(PORT, () => {
  console.log(`📧 Contact API server running on http://localhost:${PORT}`);
  console.log(`📝 Contact form endpoint: http://localhost:${PORT}/api/contact`);
  console.log("");
  console.log("SMTP Configuration:");
  console.log(`   Host: ${process.env.SMTP_HOST || "smtp.titan.email"}`);
  console.log(`   Port: ${process.env.SMTP_PORT || "587"}`);
  console.log(`   User: ${process.env.SMTP_USER || "admin@rayanfm.net"}`);
  console.log(`   To:   platforms@rayanfm.net`);
  console.log("");
  console.log(
    "💡 Make sure to configure your .env file with Titan Email credentials"
  );
  console.log("   Run: npm run setup:email");
});

// Graceful shutdown
process.on("SIGTERM", () => {
  console.log("📧 Contact API server shutting down...");
  server.close(() => {
    console.log("📧 Contact API server stopped");
    process.exit(0);
  });
});

process.on("SIGINT", () => {
  console.log("\n📧 Contact API server shutting down...");
  server.close(() => {
    console.log("📧 Contact API server stopped");
    process.exit(0);
  });
});
