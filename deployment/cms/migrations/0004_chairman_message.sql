-- A singleton content record, independent of employee profiles. The published JSON
-- is an immutable snapshot until the next explicit publish; drafts never replace it.
CREATE TABLE cms_chairman_message (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  name_ar TEXT NOT NULL CHECK(length(name_ar) BETWEEN 1 AND 120),
  name_en TEXT NOT NULL CHECK(length(name_en) BETWEEN 1 AND 120),
  message_ar TEXT NOT NULL DEFAULT '' CHECK(length(message_ar) <= 12000),
  message_en TEXT NOT NULL DEFAULT '' CHECK(length(message_en) <= 12000),
  photo_url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
  translation_status TEXT NOT NULL DEFAULT 'current' CHECK(translation_status IN ('current', 'needed', 'unavailable')),
  revision INTEGER NOT NULL DEFAULT 1 CHECK(revision > 0),
  published_revision INTEGER CHECK(published_revision > 0),
  published_at INTEGER,
  published_json TEXT CHECK(published_json IS NULL OR json_valid(published_json)),
  updated_at INTEGER NOT NULL DEFAULT (unixepoch() * 1000),
  updated_by TEXT NOT NULL DEFAULT 'seed:current-website',
  CHECK((published_json IS NULL AND published_at IS NULL AND published_revision IS NULL)
    OR (published_json IS NOT NULL AND published_at IS NOT NULL AND published_revision IS NOT NULL))
);

CREATE TABLE cms_chairman_audit (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('draft', 'published')),
  revision INTEGER NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX cms_chairman_audit_at ON cms_chairman_audit(at);
CREATE TRIGGER cms_chairman_changed AFTER UPDATE ON cms_chairman_message
BEGIN
  INSERT INTO cms_chairman_audit(id, actor, action, revision, at)
  VALUES(lower(hex(randomblob(16))), NEW.updated_by, NEW.status, NEW.revision, NEW.updated_at);
END;

-- Preserve the existing Contact-page message in both languages as an unpublished
-- initial draft. No portrait is fabricated and there is no public snapshot yet.
INSERT INTO cms_chairman_message(id, name_ar, name_en, message_ar, message_en)
VALUES(1, 'طارق أبو صالح', 'Tarek Abu Saleh', 'نحن في إذاعة الريان نؤمن بدور الإعلام المسموع الكبير والحيوي في توصيل رسالة مشرقة للعالم. نسعى جاهدين للحفاظ على مؤسستنا الإعلامية ،وتعزيزها، من خلال الدعم و التطوير المستمر، بهدف الارتقاء بالمستوى والأداء الإعلامي . نعمل على نشر العلم وتقديم محتوى ذي قيمة تسهم في تحقيق التنمية الاجتماعية ونشر الفكر الذي يعكس تقدم ورقي مجتمعاتنا.

إذاعة الريان تلتزم بتحقيق هذه الأهداف من خلال برامجنا المتنوعة والمبتكرة، ونسعى لأن نبقى عنواناً للجودة والتميز في عالم الإعلام. تعد المؤسسات الإعلامية عمودا فقريًا و نسعى لأن نكون على أمام الساحة الإعلامية من خلال تقديم محتوى ذي جودة عالية ومتنوعة تتناسب مع احتياجات وتطلعات جمهورنا الكريم في الختام، إننا نسعى بكل إخلاص وتفاني لأن نبقى رائدين في مجال الإعلام، وأن نكون داعمين للمؤسسات الإعلامية والأفراد المبدعين في هذا المجال.

إذاعة الريان تعدها منبراً للفكر و التنوع والتقدم، ونتطلع إلى المستقبل بثقة وتفاؤل مستمرون في بث رسالتنا السامية لنحقق التقدم والازدهار لمجتمعنا ولعالمنا. شكرا لكم ودمتم بخير

مع خالص التحية', 'At Rayan Radio, we believe in the great and vital role of audio media in delivering a bright message to the world. We strive diligently to preserve and enhance our media institution through continuous support and development, with the aim of elevating the level and performance of media. We work to spread knowledge and provide valuable content that contributes to achieving social development and spreading thought that reflects the progress and sophistication of our societies.

Rayan Radio is committed to achieving these goals through our diverse and innovative programs, and we strive to remain a symbol of quality and excellence in the world of media. Media institutions are considered a backbone, and we seek to be at the forefront of the media scene by providing high-quality and diverse content that suits the needs and aspirations of our dear audience. In conclusion, we strive with all sincerity and dedication to remain pioneers in the field of media, and to be supportive of media institutions and creative individuals in this field.

Rayan Radio considers itself a platform for thought, diversity and progress, and we look to the future with confidence and optimism, continuing to broadcast our noble message to achieve progress and prosperity for our society and our world. Thank you and may you remain well.

With sincere regards');
