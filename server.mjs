#!/usr/bin/env node

// Custom development server for Rayan FM (Nuxt-like experience)
import { createServer } from "vite";
import { fileURLToPath, URL } from "url";
import path from "path";
import { readFile } from "fs/promises";
import nodemailer from "nodemailer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// MIME type fixes
const mimeTypes = {
  ".js": "application/javascript",
  ".mjs": "application/javascript",
  ".ts": "application/javascript", // Serve as JS after compilation
  ".vue": "application/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".html": "text/html",
  ".webp": "image/webp",
};

// Email configuration for contact form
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
    return false;
  }
};

async function startDevServer() {
  try {
    console.log("🎵 Starting Rayan FM Development Server...");
    console.log("🔧 Nuxt-like configuration with MIME type fixes");

    const server = await createServer({
      configFile: path.resolve(__dirname, "vite.config.ts"),
      server: {
        port: 3000,
        host: true,
        open: true,
        cors: true,
        hmr: {
          overlay: true,
          port: 24678,
        },
        middlewareMode: false,
        // Custom middleware for MIME types
        middlewares: {
          use: (app) => {
            // Contact API endpoint
            app.use(async (req, res, next) => {
              if (req.method === "POST" && req.url === "/api/contact") {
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
                      res.end(
                        JSON.stringify({ error: "Missing required fields" })
                      );
                      return;
                    }

                    // Validate email format
                    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
                    if (!emailRegex.test(formData.email)) {
                      res.statusCode = 400;
                      res.setHeader("Content-Type", "application/json");
                      res.end(
                        JSON.stringify({ error: "Invalid email format" })
                      );
                      return;
                    }

                    // Send email
                    const success = await sendContactEmail(formData);

                    if (success) {
                      res.statusCode = 200;
                      res.setHeader("Content-Type", "application/json");
                      res.end(
                        JSON.stringify({ message: "Email sent successfully" })
                      );
                    } else {
                      res.statusCode = 500;
                      res.setHeader("Content-Type", "application/json");
                      res.end(
                        JSON.stringify({ error: "Failed to send email" })
                      );
                    }
                  } catch (error) {
                    res.statusCode = 500;
                    res.setHeader("Content-Type", "application/json");
                    res.end(JSON.stringify({ error: "Internal server error" }));
                  }
                });
                return;
              }

              // MIME type handling
              const ext = path.extname(req.url);
              const mimeType = mimeTypes[ext];

              if (mimeType && !res.getHeader("content-type")) {
                res.setHeader("content-type", mimeType);
              }

              // CORS headers
              res.setHeader("Access-Control-Allow-Origin", "*");
              res.setHeader(
                "Access-Control-Allow-Methods",
                "GET, POST, PUT, DELETE, OPTIONS"
              );
              res.setHeader(
                "Access-Control-Allow-Headers",
                "Content-Type, Authorization"
              );

              next();
            });
          },
        },
      },
      define: {
        __DEV__: true,
        __PREVIEW__: false,
        __NUXT_LIKE__: true,
      },
    });

    await server.listen();

    const info = server.config.server;
    const protocol = info.https ? "https" : "http";
    const host = info.host || "localhost";
    const port = info.port || 3000;

    console.log("");
    console.log("🎧 Rayan FM Development Server Ready!");
    console.log("📡 Broadcasting at:");
    console.log(`   ➜ Local:   ${protocol}://${host}:${port}/`);
    console.log(`   ➜ Network: ${protocol}://localhost:${port}/`);
    console.log("");
    console.log("🌟 Features:");
    console.log("   ✅ Hot Module Replacement (HMR)");
    console.log("   ✅ MIME Type Fixes");
    console.log("   ✅ CORS Enabled");
    console.log("   ✅ Shaka Player Support");
    console.log("   ✅ Arabic/English i18n");
    console.log("");
    console.log("📻 Ready to code your radio station!");
  } catch (error) {
    console.error("❌ Failed to start development server:", error);
    process.exit(1);
  }
}

async function startPreviewServer() {
  try {
    console.log("🎵 Starting Rayan FM Preview Server...");

    const { preview } = await import("vite");
    const server = await preview({
      configFile: path.resolve(__dirname, "vite.config.ts"),
      preview: {
        port: 4173,
        host: true,
        open: true,
        strictPort: false,
      },
    });

    console.log("📡 Rayan FM Preview Server Ready!");
    console.log("   ➜ Preview: http://localhost:4173/");
  } catch (error) {
    console.error("❌ Failed to start preview server:", error);
    process.exit(1);
  }
}

// Command line handling
const command = process.argv[2];

switch (command) {
  case "dev":
  case "development":
    startDevServer();
    break;
  case "preview":
    startPreviewServer();
    break;
  default:
    console.log("🎵 Rayan FM Server Commands:");
    console.log("  node server.mjs dev      - Start development server");
    console.log("  node server.mjs preview  - Start preview server");
    break;
}
