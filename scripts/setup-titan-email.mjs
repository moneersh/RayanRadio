#!/usr/bin/env node

// Titan Email Setup Script for Rayan Radio Contact Form
// This script helps configure the environment for Titan Email service

import fs from "fs";
import readline from "readline";
import path from "path";

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

function question(query) {
  return new Promise((resolve) => rl.question(query, resolve));
}

async function setupTitanEmail() {
  console.log("🎵 Rayan Radio - Titan Email Setup");
  console.log("=====================================");
  console.log("");

  console.log(
    "This script will help you configure Titan Email for your contact form."
  );
  console.log("");

  // Get Titan email credentials
  const smtpUser = await question(
    "Enter your Titan email address (e.g., admin@rayanfm.net): "
  );
  const smtpPass = await question("Enter your Titan email password: ");

  // Optional advanced settings
  const advancedSetup = await question(
    "Do you want to configure advanced settings? (y/N): "
  );

  let smtpHost = "smtp.titan.email";
  let smtpPort = "587";
  let smtpSecure = "false";

  if (
    advancedSetup.toLowerCase() === "y" ||
    advancedSetup.toLowerCase() === "yes"
  ) {
    smtpHost = (await question(`SMTP Host [${smtpHost}]: `)) || smtpHost;
    smtpPort = (await question(`SMTP Port [${smtpPort}]: `)) || smtpPort;
    const useSSL = await question("Use SSL instead of STARTTLS? (y/N): ");
    if (useSSL.toLowerCase() === "y") {
      smtpSecure = "true";
      smtpPort = "465";
    }
  }

  // Create .env content
  const envContent = `# Titan Email SMTP Configuration for Rayan Radio Contact Form
# Generated on ${new Date().toISOString()}

# Titan Email Settings
SMTP_HOST=${smtpHost}
SMTP_PORT=${smtpPort}
SMTP_USER=${smtpUser}
SMTP_PASS=${smtpPass}
SMTP_SECURE=${smtpSecure}
SMTP_TLS=true

# Application Settings
NODE_ENV=production

# Email Destinations
CONTACT_EMAIL=platforms@rayanfm.net
`;

  // Write .env file
  try {
    fs.writeFileSync(".env", envContent);
    console.log("");
    console.log(
      "✅ Successfully created .env file with Titan Email configuration!"
    );
    console.log("");

    // Show next steps
    console.log("📋 Next Steps:");
    console.log("");
    console.log("1. 🔐 Secure your .env file:");
    console.log(
      "   Add .env to your .gitignore file to keep credentials private"
    );
    console.log("");
    console.log("2. 📧 Improve Email Reputation:");
    console.log("   Add these DNS records to improve deliverability:");
    console.log("");
    console.log("   📍 SPF Record:");
    console.log("   Type: TXT");
    console.log("   Name: rayanfm.net");
    console.log("   Value: v=spf1 include:titan.email ~all");
    console.log("");
    console.log("   📍 DMARC Record:");
    console.log("   Type: TXT");
    console.log("   Name: _dmarc.rayanfm.net");
    console.log(
      "   Value: v=DMARC1; p=quarantine; rua=mailto:admin@rayanfm.net"
    );
    console.log("");
    console.log("   📍 DKIM Record:");
    console.log("   Generate DKIM keys in your Titan Email control panel");
    console.log(
      "   Add the public key as a TXT record for default._domainkey.rayanfm.net"
    );
    console.log("");
    console.log("3. 🧪 Test the Configuration:");
    console.log("   npm run dev");
    console.log("   Visit http://localhost:3000/contact and test the form");
    console.log("");
    console.log("4. 📊 Monitor Email Reputation:");
    console.log("   - Use MXToolbox.com to check blacklist status");
    console.log("   - Monitor delivery rates to major providers");
    console.log(
      "   - Set up Google Postmaster Tools for Gmail delivery insights"
    );
    console.log("");
    console.log(
      "🎉 Your Rayan Radio contact form is ready to use with Titan Email!"
    );
  } catch (error) {
    console.error("❌ Failed to create .env file:", error.message);
    console.log("");
    console.log("Manual Setup:");
    console.log("Create a .env file with the following content:");
    console.log("");
    console.log(envContent);
  }

  rl.close();
}

// Check if .env already exists
if (fs.existsSync(".env")) {
  console.log("⚠️  .env file already exists!");
  console.log("");
  rl.question("Do you want to overwrite it? (y/N): ", (answer) => {
    if (answer.toLowerCase() === "y" || answer.toLowerCase() === "yes") {
      setupTitanEmail();
    } else {
      console.log("Setup cancelled. Your existing .env file is preserved.");
      rl.close();
    }
  });
} else {
  setupTitanEmail();
}
