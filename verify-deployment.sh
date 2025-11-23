#!/bin/bash

# GitHub Pages Deployment Verification Script
echo "🔍 Verifying GitHub Pages deployment for rayanfm.net..."
echo ""

# Check critical files in dist/
echo "📁 Checking local build files:"
files=("dist/index.html" "dist/404.html" "dist/manifest.json" "dist/.nojekyll" "dist/CNAME")

for file in "${files[@]}"; do
    if [ -f "$file" ]; then
        echo "   ✅ $file"
    else
        echo "   ❌ $file - MISSING"
    fi
done

echo ""

# Test URLs (will fail until deployment completes)
echo "🌐 Testing live URLs (may fail if deployment in progress):"
urls=(
    "https://rayanfm.net/"
    "https://rayanfm.net/contact"
    "https://rayanfm.net/about"
    "https://rayanfm.net/manifest.json"
)

for url in "${urls[@]}"; do
    echo -n "   Testing $url: "
    if curl -s -o /dev/null -w "%{http_code}" "$url" | grep -E "^(200|301|302)$" > /dev/null; then
        echo "✅ Working"
    else
        status=$(curl -s -o /dev/null -w "%{http_code}" "$url")
        echo "❌ Status: $status"
    fi
done

echo ""
echo "📋 Next steps:"
echo "1. Wait for GitHub Actions to complete: https://github.com/moneersh/RayanRadio/actions"
echo "2. Check GitHub Pages settings: https://github.com/moneersh/RayanRadio/settings/pages"
echo "3. If still failing, check DNS: nslookup rayanfm.net"
echo "4. Test contact form: Visit https://rayanfm.net/contact and submit test"

echo ""
echo "🕐 GitHub Actions typically take 2-5 minutes to deploy changes."