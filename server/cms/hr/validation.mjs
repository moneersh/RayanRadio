import { CmsError } from '../errors.mjs';
export const MAX_RESUME_BYTES = 10 * 1024 * 1024;
export const STATUSES = ['submitted', 'under_review', 'shortlisted', 'interview_scheduled', 'interviewed', 'offer_sent', 'accepted', 'hired', 'rejected', 'withdrawn'];
export const TRANSITIONS = {
    submitted: ['under_review', 'shortlisted', 'rejected', 'withdrawn'], under_review: ['shortlisted', 'interview_scheduled', 'rejected', 'withdrawn'],
    shortlisted: ['interview_scheduled', 'rejected', 'withdrawn'], interview_scheduled: ['interviewed', 'rejected', 'withdrawn'],
    interviewed: ['offer_sent', 'rejected', 'withdrawn'], offer_sent: ['accepted', 'rejected', 'withdrawn'], accepted: ['hired', 'rejected', 'withdrawn'], hired: [], rejected: [], withdrawn: [],
};
export const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export function text(value, max, required = false) {
    if (value === undefined || value === null) {
        if (required)
            throw new CmsError('hr_fields_invalid', 400);
        return '';
    }
    if (typeof value !== 'string')
        throw new CmsError('hr_fields_invalid', 400);
    const result = value.trim();
    if (result.length > max || required && !result || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(result))
        throw new CmsError('hr_fields_invalid', 400);
    return result;
}
export const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export function richText(value, max = 40000) {
    const input = text(value, max), allowed = new Set(['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li', 'h2', 'h3', 'blockquote', 'a']);
    let result = '', offset = 0;
    const safeText = value => value.replace(/&(?!(?:amp|lt|gt|quot|#39|#x[0-9a-f]+|#[0-9]+);)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    for (const match of input.matchAll(/<\/?([a-z][a-z0-9]*)\b[^<>]*>/gi)) {
        result += safeText(input.slice(offset, match.index));
        offset = match.index + match[0].length;
        const tag = match[1].toLowerCase(), closing = match[0][1] === '/';
        if (!allowed.has(tag)) {
            result += safeText(match[0]);
            continue;
        }
        if (tag === 'a' && !closing) {
            const href = match[0].match(/\bhref\s*=\s*(["'])(.*?)\1/i)?.[2] || '';
            try {
                const url = new URL(href);
                if (url.protocol !== 'https:' || url.username || url.password || /[\s\\]/.test(href))
                    throw Error();
                result += `<a href="${escape(url.href)}" rel="noopener noreferrer">`;
            }
            catch {
                result += '<a>';
            }
        }
        else
            result += `<${closing ? '/' : ''}${tag}>`;
    }
    return result + safeText(input.slice(offset));
}
export function revision(value) { if (!Number.isSafeInteger(value) || value < 1)
    throw new CmsError('revision_required', 400); return value; }
export function iso(value, required = false) {
    if (value === null || value === undefined || value === '') {
        if (required)
            throw new CmsError('hr_date_invalid', 400);
        return null;
    }
    if (typeof value !== 'string' || value.length > 40 || !/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value)))
        throw new CmsError('hr_date_invalid', 400);
    return new Date(value).toISOString();
}
export function email(value, required = true) { const result = text(value, 254, required).toLowerCase(); if (result && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(result))
    throw new CmsError('hr_email_invalid', 400); return result; }
const opportunityFields = ['slug', 'title', 'title_ar', 'description', 'description_ar', 'department', 'opportunity_type', 'employment_type', 'work_arrangement', 'location', 'location_ar', 'responsibilities', 'responsibilities_ar', 'qualifications', 'qualifications_ar', 'vacancies', 'cover_letter_required', 'language', 'application_deadline'];
export function opportunityInput(value, updating = false) {
    if (!object(value) || Object.keys(value).some(key => ![...opportunityFields, ...(updating ? ['revision'] : [])].includes(key)))
        throw new CmsError('unexpected_hr_fields', 400);
    const result = {};
    for (const key of ['title', 'title_ar', 'department', 'location', 'location_ar'])
        result[key] = text(value[key], key === 'department' ? 120 : 250);
    for (const key of ['description', 'description_ar', 'responsibilities', 'responsibilities_ar', 'qualifications', 'qualifications_ar'])
        result[key] = richText(value[key]);
    result.slug = text(value.slug, 100) || `opportunity-${crypto.randomUUID().slice(0, 8)}`;
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(result.slug) || ['success', 'privacy', 'sitemap'].includes(result.slug))
        throw new CmsError('hr_slug_invalid', 400);
    for (const [key, choices, fallback] of [['opportunity_type', ['employment', 'volunteer', 'internship', 'freelance'], 'employment'], ['employment_type', ['', 'full_time', 'part_time', 'contract'], ''], ['work_arrangement', ['', 'on_site', 'remote', 'hybrid'], ''], ['language', ['ar', 'en'], 'ar']]) {
        result[key] = value[key] ?? fallback;
        if (!choices.includes(result[key]))
            throw new CmsError('hr_fields_invalid', 400);
    }
    result.vacancies = value.vacancies ?? 1;
    if (!Number.isSafeInteger(result.vacancies) || result.vacancies < 1 || result.vacancies > 1000)
        throw new CmsError('hr_vacancies_invalid', 400);
    result.cover_letter_required = value.cover_letter_required ?? false;
    if (typeof result.cover_letter_required !== 'boolean')
        throw new CmsError('hr_fields_invalid', 400);
    result.application_deadline = iso(value.application_deadline);
    if (!result[result.language === 'ar' ? 'title_ar' : 'title'])
        throw new CmsError('hr_title_required', 400);
    if (updating)
        result.revision = revision(value.revision);
    return result;
}
export function settingsInput(value) {
    const keys = ['revision', 'privacy_policy_version', 'privacy_notice_ar', 'privacy_notice_en', 'retention_months', 'accepting_applications', 'hr_notification_email'];
    if (!object(value) || Object.keys(value).some(key => !keys.includes(key)))
        throw new CmsError('unexpected_hr_fields', 400);
    const result = { revision: revision(value.revision), privacy_policy_version: text(value.privacy_policy_version, 80, true), privacy_notice_ar: text(value.privacy_notice_ar, 8000, true), privacy_notice_en: text(value.privacy_notice_en, 8000, true), retention_months: value.retention_months, accepting_applications: value.accepting_applications, hr_notification_email: email(value.hr_notification_email) };
    if (!Number.isSafeInteger(result.retention_months) || result.retention_months < 1 || result.retention_months > 60 || typeof result.accepting_applications !== 'boolean')
        throw new CmsError('hr_settings_invalid', 400);
    return result;
}
const mime = { pdf: 'application/pdf', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', rtf: 'application/rtf', txt: 'text/plain', odt: 'application/vnd.oasis.opendocument.text' };
const starts = (bytes, pattern) => pattern.every((v, i) => bytes[i] === v);
function zipEntries(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), files = [];
    let end = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--)
        if (view.getUint32(i, true) === 0x06054b50) {
            end = i;
            break;
        }
    if (end < 0 || view.getUint16(end + 4, true) !== 0 || view.getUint16(end + 6, true) !== 0)
        throw Error();
    const count = view.getUint16(end + 10, true);
    if (count < 2 || count > 500)
        throw Error();
    let at = view.getUint32(end + 16, true), total = 0;
    for (let n = 0; n < count; n++) {
        if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50)
            throw Error();
        const flag = view.getUint16(at + 8, true), size = view.getUint32(at + 24, true), nameLength = view.getUint16(at + 28, true), extra = view.getUint16(at + 30, true), comment = view.getUint16(at + 32, true);
        if (flag & 1 || at + 46 + nameLength + extra + comment > bytes.length)
            throw Error();
        const name = new TextDecoder('utf-8', { fatal: true }).decode(bytes.slice(at + 46, at + 46 + nameLength));
        if (name.startsWith('/') || name.split('/').includes('..') || name.includes('\\') || /vbaProject|\.exe$|\.js$|\.vbs$/i.test(name))
            throw Error();
        total += size;
        if (total > 50 * 1024 * 1024)
            throw Error();
        files.push(name);
        at += 46 + nameLength + extra + comment;
    }
    return files;
}
export async function validateResume(file) {
    if (!file || typeof file.arrayBuffer !== 'function' || typeof file.name !== 'string' || file.size < 1 || file.size > MAX_RESUME_BYTES)
        throw new CmsError('hr_resume_invalid', 400);
    const name = text(file.name, 200, true);
    if (name.includes('/') || name.includes('\\') || /[\r\n]/.test(name))
        throw new CmsError('hr_resume_invalid', 400);
    const ext = name.split('.').at(-1).toLowerCase();
    if (!mime[ext])
        throw new CmsError('hr_resume_type_invalid', 400);
    const supplied = (file.type || '').toLowerCase();
    const alternatives = { rtf: ['text/rtf'], txt: ['application/octet-stream'], doc: ['application/octet-stream'] };
    if (supplied && supplied !== mime[ext] && !alternatives[ext]?.includes(supplied))
        throw new CmsError('hr_resume_type_invalid', 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length !== file.size)
        throw new CmsError('hr_resume_invalid', 400);
    try {
        if (ext === 'pdf') {
            const head = new TextDecoder().decode(bytes.slice(0, 12));
            if (!/^%PDF-(?:1\.[0-9]|2\.0)/.test(head) || !new TextDecoder().decode(bytes.slice(-2048)).includes('%%EOF'))
                throw Error();
        }
        if (ext === 'doc' && (!starts(bytes, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]) || !new TextDecoder('utf-16le').decode(bytes).includes('WordDocument')))
            throw Error();
        if (ext === 'docx' || ext === 'odt') {
            if (!starts(bytes, [0x50, 0x4b, 0x03, 0x04]))
                throw Error();
            const names = zipEntries(bytes);
            if (ext === 'docx' && (!names.includes('[Content_Types].xml') || !names.includes('word/document.xml')))
                throw Error();
            if (ext === 'odt' && (!names.includes('mimetype') || !names.includes('content.xml') || !names.includes('META-INF/manifest.xml') || !new TextDecoder().decode(bytes.slice(0, 256)).includes('application/vnd.oasis.opendocument.text')))
                throw Error();
        }
        if (ext === 'rtf' && !/^\{\\rtf[1-9]/.test(new TextDecoder().decode(bytes.slice(0, 20))))
            throw Error();
        if (ext === 'txt' && /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
            throw Error();
    }
    catch {
        throw new CmsError('hr_resume_content_invalid', 400);
    }
    const checksum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join('');
    return { name, ext, mime: mime[ext], bytes, size: bytes.length, checksum };
}
export const sha256 = async (value) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))), b => b.toString(16).padStart(2, '0')).join('');
