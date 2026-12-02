# Offline country database

IP Geolocation by DB-IP — <https://db-ip.com>

This asset adapts **DB-IP IP to Country Lite, December 2026**, released
December 1, 2026, under the **Creative Commons Attribution 4.0 International**
license: <https://creativecommons.org/licenses/by/4.0/>.

Source and vendor download information:
<https://db-ip.com/db/download/ip-to-country-lite>

Changes: the original CSV ranges were converted to a compact binary boundary
index; adjacent identical countries were merged and non-ISO country codes were
represented as unknown. The runtime excludes private, reserved and special-use
addresses using the IANA special-purpose registries, including protocol anycast
and transition ranges. IPv4-mapped IPv6 is resolved as its underlying IPv4.
Registry references:
<https://www.iana.org/assignments/iana-ipv4-special-registry/> and
<https://www.iana.org/assignments/iana-ipv6-special-registry/>.
Country estimates may be inaccurate and do not identify a listener's
precise location. DB-IP does not endorse Rayan FM.

The map must display a visible link: **[IP Geolocation by DB-IP](https://db-ip.com)**,
as required by the provider for web pages using or displaying this database.

`manifest.json` records the exact source URL, vendor checksums, SHA-256 hashes,
edition, record counts and generated asset size. No listener data is included.

To reproduce, download the exact official gzip URL in the manifest and run:

```sh
node scripts/build-radio-geo.mjs --source /path/dbip-country-lite-2026-12.csv.gz
```

The builder refuses a different source checksum. A future monthly update needs
a reviewed change to the pinned source hashes, edition/date, runtime asset URL
and regenerated manifest/asset. Do not replace an existing pinned binary in place.

Binary version 1: 48-byte big-endian header (magic `RAYANGEO`, version, header
length, YYYYMMDD date, IPv4/IPv6 boundary counts, their offsets, record widths,
12 zero reserved bytes), followed by sorted IPv4 records (4 address bytes and
2 country ASCII bytes) and IPv6 records (16 address bytes and 2 country bytes).
Two zero country bytes mean unknown. Each record applies until the next boundary;
unknown boundaries preserve source gaps and inclusive range ends.
