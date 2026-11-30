# Rayan FM 90.2 | ZaraStudio & Shoutstream Broadcasting Proposal

**Bilingual implementation proposal — English / العربية**  
**Date:** 29 November 2026  
**Prepared for:** Rayan FM station leadership and technical operations  
**Current platforms:** ZaraStudio / ZaraRadio, BUTT, Shoutstream MediaCP (service 332), SHOUTcast 2, Liquidsoap AutoDJ, Google Drive  
**Station website:** https://rayanfm.net/

> **Decision recommended:** Keep **MediaCP AutoDJ** as the primary server-side, 24/7 scheduled broadcaster. Use **ZaraStudio + BUTT (Icecast 2)** for live studio shows, special broadcasts, and local production automation. This preserves the existing cloud media synchronization and does not require a Windows computer for regular overnight and daytime playout.

---

# English Edition

## 1. Executive summary

Rayan FM can connect ZaraStudio to its Shoutstream broadcasting service, but **ZaraStudio is a local audio playout and scheduling program, not the streaming encoder**. To send ZaraStudio output over the internet, route its audio to **BUTT**, then connect BUTT to the station's **MediaCP DJ Manager input** using **Icecast 2** and that DJ account's exact server, port, username, password, and mount point.

Two scheduling systems are available, and they serve different purposes:

- **ZaraStudio:** Schedules and plays music, jingles, announcements, interviews, and prerecorded programs *on a Windows studio computer*. BUTT transmits the resulting audio.
- **MediaCP AutoDJ:** Schedules and plays approved music and recorded shows *on the Shoutstream server*, even if the studio computer is off. General Rotation supplies continuous filler between scheduled events.

Rayan FM's Google Drive ↔ MediaCP audio-library mirror has already been implemented and tested. **Playlist creation and MediaCP calendar events remain separate operating tasks**: synchronizing a file alone does not cause it to air.

## 2. Two supported broadcasting approaches

### Approach A — ZaraStudio + BUTT + Shoutstream

```text
Studio media / ZaraStudio events
             |
             v
   ZaraStudio on Windows
  (local playlist + schedule)
             |
             v
 Audio device / virtual cable / loopback
             |
             v
      BUTT encoder (Icecast 2)
             |
             v
     MediaCP DJ Manager input
             |
             v
     Liquidsoap source priority
             |
             v
       SHOUTcast public stream
             |
             v
    rayanfm.net + radio listeners
```

**Best for:** Live presenter workflows; local sound mixing; precise studio-controlled jingles and announcements; special event programs; preparing a broadcast on a physical studio computer.

**Trade-offs:** Windows, ZaraStudio, the audio-routing device, BUTT, power, and internet access must remain reliable. If BUTT stays connected during silence, MediaCP may still treat the DJ source as active, preventing the normal AutoDJ fallback from reaching listeners.

### Approach B — MediaCP AutoDJ with server-side playlists

```text
Approved Google Drive recordings
             |
             v
Existing Drive <-> MediaCP media mirror
             |
             v
      MediaCP Media Tracks
             |
             v
    General Rotation + Playlists
             |
             v
      MediaCP Schedule calendar
             |
             v
        Liquidsoap AutoDJ
             |
             v
        SHOUTcast 8078
             |
             v
    rayanfm.net + radio listeners
```

**Best for:** 24/7 music; recurring news bulletins; prerecorded interviews; overnight programming; continuity when nobody is at the studio.

**Trade-offs:** MediaCP scheduling is not the same as studio audio mixing. A connected, on-air live DJ source can take precedence over a scheduled AutoDJ playlist. The live source must hand back control when an automated program needs to be audible.

## 3. Comparison and recommendation

| Capability | ZaraStudio + BUTT | MediaCP AutoDJ |
|---|---|---|
| Scheduling location | Windows studio computer | Hosted Shoutstream server |
| Audio delivery | External Icecast 2 encoder required | Built-in Liquidsoap playback |
| Works without studio PC | No | Yes |
| 24/7 unattended broadcasting | Possible, but dependent on the PC and encoder | **Preferred** |
| Live presenter control | **Strong** | Uses separate DJ inputs |
| Existing Google Drive → MediaCP media library | Requires an additional local media workflow | **Already compatible** |
| Main operational risk | PC failure or silent but connected encoder | Misconfigured playlists or live-source handover |

**Recommendation:** Adopt **Approach B as the default station schedule**, and retain **Approach A for dedicated live programs**. Do not replace working studio tools; assign them the tasks they perform best.

## 4. Detailed setup — ZaraStudio studio broadcasting

1. Install or confirm **ZaraStudio** on a stable Windows broadcasting PC. Create local categories for music, intros, news, jingles, interviews, and recorded shows.
2. In ZaraStudio, build playout lists and configure its **Events** or scheduled playback options for the specific studio program.
3. Route ZaraStudio's audio to a dependable Windows output, audio interface, or virtual audio cable. Confirm that the chosen BUTT input captures the actual program audio, not microphone feedback or doubled output.
4. In [MediaCP DJ Manager](https://broadcast.shoutstream.co.uk:2020/controller/Dj/332), use a dedicated account such as `zara_studio`. Keep the existing Morning Show and Online DJ accounts unchanged.
5. Click **How to Connect** for that account. Copy the *current* Icecast 2 host, **DJ input port**, username, mount point, and private password. **Do not assume the DJ port remains 6880 or 6898**: the station's provider has changed ports previously.
6. In BUTT, choose **Icecast**, enter those exact account details, choose the tested audio input, and use a compatible MP3 audio encoding profile (for example 128 kbps stereo if accepted by the service).
7. Start a controlled test, confirm a stable **Connected** state in BUTT, and listen from a second device using the public SHOUTcast output. Inspect MediaCP Stream Events if a source connects but does not become audible.
8. When the studio program finishes, **stop the BUTT streaming connection** as part of the operating procedure. Simply stopping ZaraStudio playback is not enough to guarantee that AutoDJ will become audible.

**Priority handling:** Use a higher priority for a live program that should interrupt another studio feed. The previously discussed example is Morning Show **50**, Online DJ **10**, with AutoDJ as the final fallback. Confirm current values in DJ Manager before altering them. Multiple DJ sources should use **Icecast 2 and their assigned mount points** for expected priority behavior.

## 5. Detailed setup — 24/7 MediaCP AutoDJ

1. Verify that the approved songs and programs exist in the mirrored MediaCP production folders, with valid durations and metadata.
2. Open [MediaCP Playlists](https://broadcast.shoutstream.co.uk:2020/controller/AudioPlaylist/332). Create a **Rayan FM — General Rotation 24/7** playlist with several approved songs (or an approved music folder); enable General Rotation for the full day.
3. Retain the existing **Night Songs** playlist until its current role and weight have been reviewed. Two active General Rotation playlists can both supply content; avoid unplanned mixing.
4. Create separate playlists, such as **Morning Music**, **Daytime Music**, **Night Music**, **Daily News**, **Cultural Program**, and **Recorded Interviews**. For time-critical programs, use a playlist with the *specific approved recording*, disable shuffle, and verify its duration.
5. Open [MediaCP Schedule](https://broadcast.shoutstream.co.uk:2020/controller/Event/332). Add Playlist events with start/end time, recurrence, shuffle, loop, and interrupt options appropriate to the content.
6. Set the station's scheduling timezone to **Asia/Damascus (Syria)** if account permissions allow; otherwise ask Shoutstream support to change it. The panel was previously shown as **Asia/Dubai**, which is **one hour ahead of Damascus**. Confirm the calendar display and review existing event times before editing.
7. Keep AutoDJ running in the background as the default broadcaster. Configure **General Rotation** to fill every gap between scheduled programs; no need to create 24 separate hourly events.
8. Test one short scheduled program during an agreed broadcast-safe period, and verify the intended return to General Rotation afterward. Do not restart AutoDJ or disconnect an active source without the studio's approval.

**Crucial rule:** A MediaCP scheduled playlist does **not necessarily override a continuously connected and on-air Online DJ source**. For a fully automatic calendar, allow AutoDJ to be the normal source and connect live DJs only during their own programs. If Online DJ must remain connected 24/7, the operator must play the scheduled recording locally or arrange an approved source handover.

## 6. Illustrative Syria-time program schedule

*All times below are examples in **Asia/Damascus**; nothing is being scheduled by this proposal.*

| Syria local time | Program | Playout owner |
|---|---|---|
| 00:00–06:00 | Night music / general rotation | MediaCP AutoDJ |
| 06:00–08:00 | Morning Show | Live DJ through BUTT |
| 08:00–12:00 | Morning rotation | MediaCP AutoDJ |
| 12:00–12:10 | Daily news bulletin | MediaCP scheduled playlist |
| 12:10–15:00 | Daytime music | MediaCP AutoDJ |
| 15:00–16:00 | Cultural recorded program | MediaCP scheduled playlist |
| 16:00–19:00 | Daytime/evening rotation | MediaCP AutoDJ |
| 19:00–20:00 | Recorded interview | MediaCP scheduled playlist |
| 20:00–24:00 | Evening and night music | MediaCP AutoDJ |

If the dashboard still shows **Asia/Dubai**, add one hour to every Damascus time when entering the equivalent local panel time, after checking how MediaCP stores and displays existing events.

## 7. Google Drive and content workflow

The station's existing **Google Drive ↔ MediaCP two-way mirror** runs through GitHub Actions and Rclone, according to the implementation handover. It transfers eligible MP3/AAC recordings and mirrors approved changes between the designated Drive production library and MediaCP's FTP media root. The mirror has its own checkpoints and recovery safeguards and **should not be replaced by a separate competing synchronization job**.

Suggested editorial flow:

1. Producers place new material in **Submissions**.
2. An authorized reviewer validates sound quality, metadata, editorial content, and broadcast rights.
3. Approved media enters the designated production path and is synchronized to MediaCP.
4. An operator checks that MediaCP indexed the file and adds it to the appropriate **playlist**.
5. A program producer assigns the playlist to the **schedule** where required.
6. A studio operator verifies the actual on-air handover.

A file appearing in Google Drive or Media Tracks is **not automatically on the air**. Editing, moving, or deleting a mirrored production file may propagate to the other side; review playlist references first.

## 8. Operational safeguards and responsibilities

- **Continuity:** Avoid server restarts, unapproved port/password changes, or source disconnections during a live program.
- **Encoder behavior:** Test what happens if ZaraStudio stops but BUTT remains connected; define an explicit stop-stream checklist.
- **Timezone:** Use **Asia/Damascus** as the authoritative published schedule and verify daylight/timezone conversions when entering times into any different interface.
- **Rights and approval:** Broadcast only content cleared by the station for its intended distribution and territory.
- **Security:** Store DJ and FTP secrets privately. Do not put them in GitHub Markdown, screenshots, or website frontend code.
- **Monitoring:** Review MediaCP Stream Events, scheduled-event results, AutoDJ status, and the synchronization workflow's failure reports.
- **Roles:** Production team approves recordings and timing; technical operations validates encoder routing and on-air priority; digital platforms maintains documentation and integrations; station leadership approves programming policy and changes.

## 9. Phased implementation

| Phase | Action | Acceptance check |
|---|---|---|
| 1 | Confirm Syria timezone and current DJ settings | Calendar and DJ Manager reviewed; no on-air disruption |
| 2 | Build one all-day General Rotation playlist | AutoDJ fills unscheduled periods |
| 3 | Add one prerecorded program playlist and test event | Program plays at intended Syria time and returns to rotation |
| 4 | Configure ZaraStudio + BUTT for a dedicated live studio account | Studio feed connects and disconnects cleanly |
| 5 | Verify priority handovers | High-priority show → lower-priority live source, or AutoDJ when none remain |
| 6 | Train operators and document daily checks | Studio team can run the workflow without configuration changes |

**Decision requested from management:** Approve the **AutoDJ-first** operating model, a standard **Asia/Damascus** schedule, one controlled pilot program, and the division of responsibility between studio playout and server-side automation.

## 10. Relevant links

- [ZaraStudio official website](https://www.zarastudio.es/en/)
- [BUTT audio streaming encoder](https://danielnoethen.de/butt/)
- [Rayan FM MediaCP Playlist Manager](https://broadcast.shoutstream.co.uk:2020/controller/AudioPlaylist/332)
- [Rayan FM MediaCP Schedule](https://broadcast.shoutstream.co.uk:2020/controller/Event/332)
- [Rayan FM MediaCP DJ Manager](https://broadcast.shoutstream.co.uk:2020/controller/Dj/332)
- [MediaCP AutoDJ guide](https://www.mediacp.net/doc/audio-broadcaster-guide/broadcasting-with-autodj/)
- [MediaCP scheduling documentation](https://www.mediacp.net/doc/user-manual/audio/playlists/scheduling/)

---

# النسخة العربية

## ١. الملخص التنفيذي

يمكن استخدام برنامج **ZaraStudio** مع خدمة البث الإذاعي لدى **Shoutstream**، لكن البرنامج مخصص **لتشغيل المواد الصوتية وجدولتها محلياً على جهاز يعمل بنظام Windows**، وليس لإرسال البث إلى الإنترنت بمفرده. ولإيصال صوت ZaraStudio إلى المستمعين، يُنقل الصوت إلى برنامج الترميز والإرسال **BUTT**، الذي يتصل بخدمة **MediaCP** عبر بروتوكول **Icecast 2** باستخدام بيانات حساب مذيع مخصص.

أمام راديو ريان نهجان متكاملان:

- **ZaraStudio مع BUTT:** لإدارة الموسيقى والفواصل والأخبار والبرامج المسجلة من حاسوب الاستوديو، مع إمكانية التحكم المباشر أثناء البرامج الحية.
- **MediaCP AutoDJ:** لبث الأغاني والبرامج المسجلة وفق جدول زمني يعمل على خادم Shoutstream طوال اليوم، حتى عندما يكون حاسوب الاستوديو مغلقاً.

لقد أُنجز بالفعل **نظام المزامنة الثنائية بين Google Drive ومكتبة MediaCP**. أمّا **إنشاء قوائم التشغيل وربطها بجدول البث** فهو عمل مستقل لم يُنجز بمجرد رفع الملفات أو مزامنتها.

**التوصية:** اعتماد **AutoDJ** بوصفه أساس البث الآلي على مدار الساعة، واستخدام **ZaraStudio + BUTT** للبرامج الحية والإنتاج المحلي والبث الخاص.

## ٢. طريقتا العمل المقترحتان

### الطريقة الأولى — ZaraStudio + BUTT + Shoutstream

```text
الموسيقى والبرامج والفواصل في الاستوديو
                 ↓
  ZaraStudio على حاسوب Windows
          (التشغيل والجدولة)
                 ↓
   جهاز الصوت أو كابل صوت افتراضي
                 ↓
      BUTT باستخدام Icecast 2
                 ↓
      حساب المذيع في MediaCP
                 ↓
       أولوية المصادر الحية
                 ↓
        بث SHOUTcast العام
                 ↓
        الموقع والتطبيقات
```

**مناسبة لـ:** البرامج المباشرة، والتحكم اليدوي في الفواصل والمقابلات، وتشغيل المواد من الاستوديو، والبث الخاص الذي يحتاج إلى تحكم فوري من الفريق الفني.

**القيود:** يجب أن يظل الحاسوب وبرنامج ZaraStudio ووسيلة توجيه الصوت وبرنامج BUTT والاتصال بالإنترنت في حالة عمل. وإذا ظل BUTT متصلاً أثناء الصمت، فقد يظل مصدر المذيع الحي نشطاً، فلا يصل صوت AutoDJ إلى المستمعين.

### الطريقة الثانية — التشغيل الآلي عبر MediaCP AutoDJ

```text
المواد الصوتية المعتمدة في Google Drive
                   ↓
  المزامنة الحالية بين Drive وMediaCP
                   ↓
             Media Tracks
                   ↓
      قوائم التشغيل والتدوير العام
                   ↓
            جدول MediaCP
                   ↓
          Liquidsoap AutoDJ
                   ↓
             SHOUTcast
                   ↓
         الموقع والمستمعون
```

**مناسبة لـ:** البث على مدار الساعة، والأغاني الليلية، والنشرات الدورية، والبرامج المسجلة، واستمرار الإذاعة دون وجود مشغل داخل الاستوديو.

**القيود:** لا يقوم جدول AutoDJ بالضرورة بمقاطعة مصدر مذيع حي متصل وموجود على الهواء. يجب تنظيم الانتقال من المصدر الحي إلى AutoDJ حتى تُسمع البرامج المجدولة في مواعيدها.

## ٣. المقارنة والتوصية

| العنصر | ZaraStudio مع BUTT | MediaCP AutoDJ |
|---|---|---|
| مكان الجدولة | حاسوب الاستوديو | خادم Shoutstream |
| طريقة الإرسال | يحتاج إلى BUTT أو مرمّز خارجي | تشغيل مدمج عبر Liquidsoap |
| العمل دون حاسوب الاستوديو | لا | نعم |
| البث الآلي ٢٤ ساعة | ممكن لكنه يعتمد على الحاسوب | **الخيار الأفضل** |
| التحكم أثناء البرامج الحية | **ممتاز** | عبر حسابات المذيعين الحية |
| الاستفادة من مزامنة Google Drive الحالية | تتطلب مساراً إضافياً للملفات المحلية | **متوافقة مع النظام الحالي** |
| الخطر التشغيلي الأهم | تعطل الحاسوب أو بقاء اتصال صامت | خطأ في الجدولة أو انتقال المصادر |

**القرار المقترح:** استخدام MediaCP للبث الآلي اليومي، والإبقاء على ZaraStudio في الاستوديو عندما تكون هناك حاجة إلى التحكم الحي في الصوت والبرنامج.

## ٤. إعداد البث من الاستوديو باستخدام ZaraStudio

1. تثبيت **ZaraStudio** أو التحقق من عمله على حاسوب Windows مناسب للبث، وتنظيم الملفات إلى موسيقى وفواصل وأخبار وبرامج مسجلة.
2. إنشاء قوائم التشغيل والأحداث الزمنية داخل ZaraStudio وفق احتياجات البرنامج الحي.
3. توجيه صوت البرنامج إلى جهاز صوت مناسب أو كابل صوت افتراضي، ثم اختيار مصدر الإدخال الصحيح داخل **BUTT**، مع التأكد من عدم وجود صدى أو تكرار للصوت.
4. فتح [DJ Manager](https://broadcast.shoutstream.co.uk:2020/controller/Dj/332) في MediaCP، وإنشاء حساب مستقل للاستوديو مثل `zara_studio` من دون تعديل حسابي Morning Show أو Online DJ.
5. فتح **How to Connect** في حساب المذيع، ونسخ المضيف والمنفذ الحالي واسم المستخدم ونقطة الربط وكلمة المرور الخاصة بالحساب. **يجب عدم افتراض أن المنفذ ما زال 6880 أو 6898**، لأن أرقام المنافذ تغيرت سابقاً.
6. في BUTT اختيار بروتوكول **Icecast 2** وإدخال البيانات كما تظهر في MediaCP، ثم اختيار جهاز الصوت وإعداد ترميز متوافق مثل MP3 بسرعة 128 kbps إن كان الخادم يقبله.
7. إجراء اختبار في وقت متفق عليه، والتحقق من حالة **Connected** ثم الاستماع إلى البث العام من جهاز آخر. عند حدوث مشكلة، تراجع سجلات **Stream Events**.
8. عند انتهاء البرنامج يجب **إيقاف اتصال البث في BUTT** وفق إجراء تشغيلي واضح؛ فإيقاف الصوت داخل ZaraStudio وحده لا يضمن عودة AutoDJ للمستمعين.

**الأولويات:** يمكن تخصيص أولوية أعلى للبرنامج الذي يُسمح له بمقاطعة مصدر مباشر آخر. المثال الذي نوقش سابقاً هو **Morning Show = 50**، و**Online DJ = 10**، ثم AutoDJ كبديل أخير. يجب التأكد من القيم الحالية قبل تعديلها. والأفضل استخدام **Icecast 2 ونقطة الربط المحددة لكل حساب** لضمان انتقال المصادر كما هو متوقع.

## ٥. إعداد MediaCP AutoDJ للعمل ٢٤ ساعة

1. التأكد من وصول الأغاني والبرامج المعتمدة إلى مجلدات MediaCP المتزامنة، والتحقق من مددها وبياناتها الوصفية.
2. فتح [قوائم التشغيل في MediaCP](https://broadcast.shoutstream.co.uk:2020/controller/AudioPlaylist/332) وإنشاء قائمة باسم **Rayan FM — General Rotation 24/7**، تحتوي على أغنيات معتمدة، مع تفعيل **General Rotation** طوال اليوم.
3. المحافظة على قائمة **Night Songs** الحالية إلى حين مراجعة دورها ووزن تدويرها؛ فقد تتداخل أكثر من قائمة تدوير عام إذا كانت مفعلة معاً.
4. إنشاء قوائم مستقلة، مثل **Morning Music** و**Daytime Music** و**Night Music** و**Daily News** و**Cultural Program** و**Recorded Interviews**. وللبرامج ذات التوقيت الدقيق، تُستخدم قائمة تحتوي على التسجيل المطلوب نفسه مع إيقاف التشغيل العشوائي.
5. فتح [جدول البث](https://broadcast.shoutstream.co.uk:2020/controller/Event/332) وإنشاء حدث من نوع **Playlist** مع تحديد وقت البداية والنهاية والتكرار وخيارات الخلط والتكرار والمقاطعة وفق البرنامج.
6. ضبط المنطقة الزمنية الرسمية على **Asia/Damascus (توقيت سوريا)** إن كان ذلك متاحاً، أو طلب تغييرها من Shoutstream. ظهر سابقاً أن لوحة التحكم تستخدم **Asia/Dubai**، وهو متقدم **بساعة واحدة** على دمشق. يجب مراجعة مواعيد الأحداث القديمة قبل أي تغيير.
7. إبقاء AutoDJ قيد التشغيل بصفته المصدر الآلي الافتراضي، مع استخدام قائمة التدوير العام لملء الفترات غير المجدولة؛ لا حاجة إلى إنشاء حدث لكل ساعة من اليوم.
8. اختبار برنامج مسجل قصير في فترة لا تتعارض مع برنامج حي، والتحقق من عودة التدوير العام بعد انتهائه، دون إعادة تشغيل الخدمة أو قطع مصدر حي من غير موافقة.

**قاعدة مهمة:** قوائم AutoDJ المجدولة **لا تتجاوز تلقائياً** مصدراً حياً متصلاً وموجوداً على الهواء طوال الوقت. إذا كانت الإذاعة تريد جدولة آلية حقيقية، يكون AutoDJ المصدر المعتاد، ويتصل المذيعون عند برامجهم فقط. أمّا إذا كان Online DJ سيبقى متصلاً دائماً، فيجب تشغيل المواد المجدولة من المصدر الحي نفسه أو تنظيم تسليم التحكم إلى AutoDJ.

## ٦. مثال لجدول يومي بتوقيت سوريا

*هذا جدول توضيحي وفق **Asia/Damascus**، ولم يتم إنشاؤه فعلياً في MediaCP.*

| الوقت بتوقيت سوريا | البرنامج | مصدر التشغيل |
|---|---|---|
| 00:00–06:00 | أغاني الليل والتدوير العام | AutoDJ |
| 06:00–08:00 | البرنامج الصباحي | مذيع حي عبر BUTT |
| 08:00–12:00 | موسيقى الصباح | AutoDJ |
| 12:00–12:10 | نشرة الأخبار | قائمة مجدولة |
| 12:10–15:00 | موسيقى النهار | AutoDJ |
| 15:00–16:00 | برنامج ثقافي مسجل | قائمة مجدولة |
| 16:00–19:00 | موسيقى النهار والمساء | AutoDJ |
| 19:00–20:00 | مقابلة مسجلة | قائمة مجدولة |
| 20:00–24:00 | موسيقى المساء والليل | AutoDJ |

إذا بقيت اللوحة على توقيت دبي، تضاف **ساعة واحدة** إلى وقت دمشق عند إدخال الموعد المقابل، بعد التحقق من طريقة عرض MediaCP للمواعيد الحالية.

## ٧. دور Google Drive ومراحل اعتماد المحتوى

يستخدم راديو ريان بالفعل **مزامنة ثنائية الاتجاه بين Google Drive ومكتبة MediaCP** بواسطة GitHub Actions وRclone. تنقل المنظومة الملفات الصوتية المؤهلة من نوع MP3 وAAC وتتابع التعديلات ضمن نطاق المكتبة الإنتاجية المحددة، مع نقاط تحقق ونسخ استرداد. **لا يجوز تشغيل مهمة مزامنة منافسة لها من دون مراجعة تقنية**.

مسار العمل التحريري المقترح:

1. يرفع المنتجون المواد الجديدة إلى **Submissions**.
2. يراجع المسؤول المحتوى والجودة وبيانات التسجيل وحقوق البث.
3. تُنقل المادة المعتمدة إلى المسار الإنتاجي المتزامن مع MediaCP.
4. يتحقق المشغّل من فهرسة الملف ويضيفه إلى **قائمة التشغيل** المناسبة.
5. يحدد مسؤول البرامج موعد القائمة داخل **جدول البث** عند الحاجة.
6. يتأكد فريق الاستوديو من تشغيل البرنامج وانتقال المصادر بشكل صحيح.

وجود الملف في Google Drive أو Media Tracks **لا يعني بثه تلقائياً**. ويجب مراجعة قوائم التشغيل قبل نقل ملف إنتاجي أو حذفه؛ لأن التغيير قد ينتقل إلى الطرف الآخر بفعل المزامنة الثنائية.

## ٨. الضوابط التشغيلية والمسؤوليات

- **استمرارية البث:** الامتناع عن إعادة تشغيل الخادم أو تغيير منافذ الاتصال وكلمات المرور أو قطع المذيعين أثناء البث دون موافقة.
- **انتهاء البث المحلي:** اختبار ما يحدث إذا توقف ZaraStudio وبقي BUTT متصلاً، ووضع إجراء واضح لإيقاف الإرسال.
- **الوقت الرسمي:** اعتماد **Asia/Damascus** للبرنامج المنشور والتحقق من التحويل عند إدخال المواعيد في واجهات تستخدم مناطق أخرى.
- **حقوق المحتوى:** عدم بث مواد غير معتمدة تحريرياً أو غير مصرح بتوزيعها.
- **حماية المعلومات:** الاحتفاظ ببيانات المذيعين وFTP في أماكن آمنة وعدم نشرها في GitHub أو واجهة الموقع أو الصور.
- **المراقبة:** مراجعة Stream Events وحالة AutoDJ ونتائج الأحداث ومهام مزامنة الملفات.
- **توزيع المهام:** يعتمد فريق الإنتاج المحتوى والمواعيد، ويؤكد الفريق الفني توجيه الصوت وانتقال الأولويات، ويتابع فريق المنصات الرقمية التوثيق والتكاملات، وتوافق الإدارة على سياسة البث والتغييرات الجوهرية.

## ٩. خطة التنفيذ المرحلية

| المرحلة | الإجراء | معيار النجاح |
|---|---|---|
| ١ | تأكيد توقيت سوريا وإعدادات حسابات المذيعين | صحة الوقت والإعدادات دون تعطيل البث |
| ٢ | إنشاء قائمة General Rotation تعمل طوال اليوم | تشغيل الموسيقى آلياً في الأوقات غير المجدولة |
| ٣ | إنشاء قائمة برنامج مسجل واختبار موعدها | بث التسجيل بوقت دمشق والعودة للتدوير العام |
| ٤ | إعداد ZaraStudio مع BUTT وحساب استوديو مستقل | اتصال مستقر وانفصال سليم بعد البرنامج |
| ٥ | اختبار انتقال الأولويات | العودة إلى المصدر الحي الأدنى أو إلى AutoDJ عند غياب المذيعين |
| ٦ | تدريب المشغلين وتوثيق المهام اليومية | قدرة الفريق على التشغيل دون تعديل إعدادات الخادم |

**الموافقة المطلوبة من الإدارة:** اعتماد نهج **AutoDJ أولاً** في جدولة البرامج الآلية، واعتماد توقيت **Asia/Damascus**، وتخصيص فترة اختبار آمنة، وتحديد المسؤوليات بين تشغيل الاستوديو وإدارة البث الآلي على الخادم.

## ١٠. المراجع والروابط

- [الموقع الرسمي لبرنامج ZaraStudio](https://www.zarastudio.es/en/)
- [برنامج BUTT لإرسال الصوت](https://danielnoethen.de/butt/)
- [قوائم التشغيل في Rayan FM MediaCP](https://broadcast.shoutstream.co.uk:2020/controller/AudioPlaylist/332)
- [تقويم البث في Rayan FM MediaCP](https://broadcast.shoutstream.co.uk:2020/controller/Event/332)
- [إدارة المذيعين في MediaCP](https://broadcast.shoutstream.co.uk:2020/controller/Dj/332)
- [دليل MediaCP AutoDJ](https://www.mediacp.net/doc/audio-broadcaster-guide/broadcasting-with-autodj/)
- [توثيق جدولة MediaCP](https://www.mediacp.net/doc/user-manual/audio/playlists/scheduling/)

---

**Document status / حالة الوثيقة:** Proposal only — no station settings or schedules were changed. / مقترح فقط — لم يُعدَّل أي إعداد أو موعد بث فعلي.
