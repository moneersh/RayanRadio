#!/bin/bash

# GitHub Pages Deployment Script for Rayan FM
echo "🚀 Deploying Rayan FM to GitHub Pages..."

# Clean previous build
echo "🧹 Cleaning previous build..."
rm -rf dist

# Build the project
echo "🔨 Building the project..."
npm run build

# Verify critical files exist
echo "✅ Verifying build output..."

if [ ! -f "dist/index.html" ]; then
    echo "❌ Error: index.html not found in dist/"
    exit 1
fi

if [ ! -f "dist/404.html" ]; then
    echo "❌ Error: 404.html not found in dist/"
    exit 1
fi

if [ ! -f "dist/manifest.json" ]; then
    echo "❌ Error: manifest.json not found in dist/"
    exit 1
fi

if [ ! -f "dist/.nojekyll" ]; then
    echo "❌ Error: .nojekyll not found in dist/"
    exit 1
fi

echo "✅ All critical files present:"
echo "   ✓ index.html"
echo "   ✓ 404.html"  
echo "   ✓ manifest.json"
echo "   ✓ .nojekyll"

# Check if we're in a git repository
if [ ! -d ".git" ]; then
    echo "❌ Error: Not in a git repository"
    exit 1
fi

# Add, commit, and push
echo "📦 Committing changes..."
git add .
git commit -m "🚀 Deploy: Update build with SPA routing and manifest fixes"

echo "⬆️  Pushing to GitHub..."
git push origin main

echo "🎉 Deployment complete!"
echo ""
echo "🌐 Your site will be available at: https://rayanfm.net"
echo "⏰ It may take a few minutes for changes to propagate."
echo ""
echo "📝 Test these URLs after deployment:"
echo "   • https://rayanfm.net/contact (should work now)"
echo "   • https://rayanfm.net/about"
echo "   • https://rayanfm.net/programs"
echo "   • https://rayanfm.net/manifest.json (should return 200)"
echo ""
echo "📧 Contact requires the Node backend; see docs/CONTACT_SETUP.md."