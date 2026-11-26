# Rayan FM 90.2 — MediaCP Broadcast Scheduling Guide

This guide explains how to schedule live DJ programs, prerecorded shows, playlists, and relay streams for **Rayan FM 90.2** using the Shoutstream-hosted **MediaCP** control panel.

> **Station:** Rayan FM 90.2  
> **MediaCP Service ID:** `332`  
> **Public SHOUTcast service port:** `8078`  
> **Schedule page:** https://broadcast.shoutstream.co.uk:2020/controller/Event/332

## 1. Open the broadcast schedule

1. Sign in to your Shoutstream/MediaCP account.
2. Select the Rayan FM streaming service.
3. Click **Schedule** in the left navigation menu, or open the [MediaCP Schedule](https://broadcast.shoutstream.co.uk:2020/controller/Event/332) directly.
4. Verify the calendar's **timezone** before creating an event. The control panel has previously displayed **Asia/Dubai**; confirm the timezone in use when scheduling programs for listeners in Syria or other regions.

## 2. Create a scheduled event

1. Choose the date and desired time on the schedule calendar.
2. Select an available time range or use the calendar's event-creation control (the exact interaction may vary with the MediaCP version).
3. Select the event type, such as **DJ**, **Playlist**, or **Relay**, if available.
4. Enter the program name and choose the associated DJ account, playlist, or relay source.
5. Configure the start time, end time, and any repeat rule, such as daily or weekly.
6. Review the settings and save the event.
7. Confirm that the new entry appears on the schedule calendar.

## 3. Understand each event type

### Live DJ event

Use a **DJ** event for a presenter who broadcasts live from an encoder such as **BUTT**.

- The event represents the planned program time.
- The DJ must still start their encoder and establish a connection; adding a calendar event does **not** automatically turn on their computer or start BUTT.
- If **Scheduled Access Only** is enabled for the DJ account, the schedule may restrict when that DJ is allowed to connect. Leave this setting disabled while initially testing unless strict access windows are required.
- If the interface offers an **Automatic Disconnect** option, use it only when you intend for the system to end that DJ's connection at the event boundary.

### Scheduled playlist or prerecorded show

Use a **Playlist** event for music, recorded programs, or other files uploaded to MediaCP.

- Upload files to **Media** first.
- Organize the content under **Playlists**.
- Schedule the playlist to play at the chosen time.
- Review any shuffle, repeat, or interruption options available in the event editor.
- **Important:** Scheduling an AutoDJ playlist does not necessarily override a connected live DJ. AutoDJ playback and live DJ priority are different controls.

### Relay event

Use a **Relay** event, if supported by your service, to play an external stream during a defined time window. Verify the relay URL and test it before relying on it for a scheduled program.

## 4. Example daily schedule

The following times are **illustrative only**, not Rayan FM's confirmed programming schedule.

| Time | Program | Event type | Source |
| --- | --- | --- | --- |
| 06:00–08:00 | Morning Show | Live DJ | `morning_show` |
| 08:00–10:00 | Morning Music | Playlist | AutoDJ |
| 10:00–12:00 | Rayan FM Live | Live DJ | `online_dj` |
| 12:00–13:00 | Recorded Program | Playlist | AutoDJ |
| Other hours | Continuous broadcasting | Fallback | Online DJ when connected, otherwise AutoDJ |

Set the calendar timezone correctly before entering these hours.

## 5. How live DJ priority works

Rayan FM uses a priority system so a higher-priority presenter can interrupt a lower-priority source.

| Priority order | Source | Example priority | Expected behavior |
| --- | --- | --- | --- |
| Highest | Morning Show (`morning_show`) | `50` | Takes over when connected |
| Lower | Online DJ (`online_dj`) | `10` | Returns after Morning Show disconnects, if still connected |
| Final fallback | AutoDJ | Built-in fallback | Plays when no live DJ source is active |

**Expected sequence:**

1. Online DJ is connected and on air.
2. Morning Show connects and takes over.
3. Morning Show disconnects; Online DJ resumes automatically.
4. If Online DJ also disconnects, AutoDJ provides the fallback audio.

For reliable priority switching, configure both DJ encoders to connect using **Icecast 2**, with their **own DJ account credentials and assigned mount points**. Use the current connection details from **DJ Manager → How to Connect**; **do not assume older input port numbers are still correct**, because Rayan FM's DJ ports have changed previously.

> **Caution:** Changing DJ priorities or restarting AutoDJ may interrupt the current broadcast. Arrange any live tests or changes with the station team before proceeding.

## 6. Recommended initial settings

- Keep **AutoDJ enabled** as a fallback.
- Use separate DJ Manager accounts for each presenter or studio.
- Use **BUTT with Icecast 2** for the live DJ connections that participate in priority switching.
- Initially leave **Scheduled Access Only** disabled unless access must be restricted to calendar events.
- Avoid automatically disconnecting a DJ at the end of an event until the intended handover has been tested.
- Confirm whether scheduled playlists should run only during AutoDJ time or require another planned handover.

## 7. Test a schedule safely

1. Confirm the public station stream is currently playing normally.
2. Verify that the expected DJ accounts are connected and that AutoDJ is ready as a fallback.
3. Create a **test event** for a future window rather than changing a live program immediately.
4. Check the event start time and timezone.
5. At the planned test time, confirm the expected source is selected.
6. Review [Stream Events](https://broadcast.shoutstream.co.uk:2020/controller/EventLog/332) for DJ **Connect**, **Disconnect**, **On Air**, and AutoDJ events.
7. If needed, inspect the [Log Manager](https://broadcast.shoutstream.co.uk:2020/page/logmanager?serverID=332) for technical errors.

**Do not restart the SHOUTcast server, stop AutoDJ, or disconnect an active broadcaster during a live program without explicit approval.**

## Useful links

- [MediaCP Station Overview](https://broadcast.shoutstream.co.uk:2020/controller/MediaService/332)
- [Broadcast Schedule](https://broadcast.shoutstream.co.uk:2020/controller/Event/332)
- [DJ Manager](https://broadcast.shoutstream.co.uk:2020/controller/Dj/332)
- [Media Library](https://broadcast.shoutstream.co.uk:2020/controller/Media/332)
- [Playlists](https://broadcast.shoutstream.co.uk:2020/controller/AudioPlaylist/332)
- [Stream Events](https://broadcast.shoutstream.co.uk:2020/controller/EventLog/332)
- [Log Manager](https://broadcast.shoutstream.co.uk:2020/page/logmanager?serverID=332)

---

*Prepared for the Rayan FM technical team. Update examples and connection information to match the current MediaCP configuration before publishing as official operational procedure.*
