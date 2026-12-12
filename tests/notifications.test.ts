import assert from 'node:assert/strict';
import test from 'node:test';
import { parseInline, parseMarkdown } from '../src/lib/docs/markdown.ts';
import {
    announcementLink,
    announcementImage,
    NOTIFICATIONS_URL,
    isActive,
    parseNotificationFeed,
} from '../src/lib/notifications.ts';

const notice = {
    id: '60fc2795-a156-45bb-aec3-7ae4ee40982b',
    title: '  New release  ',
    message: '  Read the release notes.\n',
    startsAt: '2028-02-29T11:00:00+02:00',
    endsAt: '2028-02-29T09:30:00.500Z',
};

test('announcement windows include the start and exclude the end across time zones', () => {
    const [item] = parseNotificationFeed({ notifications: [notice] });
    assert.equal(item.startsAt, Date.parse('2028-02-29T09:00:00Z'));
    assert.equal(item.endsAt, Date.parse('2028-02-29T09:30:00.500Z'));
    assert.equal(isActive(item, item.startsAt - 1), false);
    assert.equal(isActive(item, item.startsAt), true);
    assert.equal(isActive(item, item.endsAt - 1), true);
    assert.equal(isActive(item, item.endsAt), false);
});

test('reject broken feeds and skip malformed announcements without losing valid entries', () => {
    for (const data of [null, [], {}, { notifications: {} }])
        assert.throws(() => parseNotificationFeed(data));
    assert.deepEqual(parseNotificationFeed({ notifications: [] }), []);
    const invalid = [
        { id: 'new-feature' },
        { id: '00000000-0000-0000-0000-000000000000' },
        { title: '' },
        { title: 'x'.repeat(101) },
        { message: '   ' },
        { message: 'x'.repeat(501) },
        { message: ['an array'] },
        { startsAt: '2028-02-29T09:00' },
        { startsAt: '2027-02-29T09:00:00Z' },
        { startsAt: '2027-05-01T24:00:00Z' },
        { startsAt: notice.endsAt },
        { endsAt: '2028-02-29T08:00:00Z' },
        { endsAt: null },
    ].map((fields) => ({ ...notice, ...fields }));
    const notifications = [false, null, ...invalid];
    assert.deepEqual(parseNotificationFeed({ notifications }), []);
    assert.equal(parseNotificationFeed({ notifications: [...notifications, notice] }).length, 1);
});

test('use the first valid UUID ignoring case and order unseen notices by newest start', () => {
    const later = {
        ...notice,
        id: '0191538f-072d-731a-8303-ce91d41ce4c1',
        startsAt: '2028-02-29T09:15Z',
    };
    const feed = parseNotificationFeed({
        notifications: [
            { ...notice, id: notice.id.toUpperCase() },
            { ...notice, title: 'Duplicate' },
            later,
        ],
    });
    assert.deepEqual(
        feed.map((n) => n.id),
        [later.id, notice.id]
    );
    assert.equal(feed[1].title, 'New release');
    assert.equal(feed[1].message, 'Read the release notes.');
});

test('keep only plain copy and complete translations in supported languages', () => {
    const ro = { title: 'Noutăți', message: 'O versiune nouă.' };
    const [item] = parseNotificationFeed({
        notifications: [
            {
                ...notice,
                url: 'https://example.com',
                translations: { ro, fr: { title: 'Nouveau' }, unknown: ro },
            },
        ],
    });
    assert.deepEqual(item.translations, { ro });
    assert.ok(!('url' in item));
});

test('notification Markdown keeps single line breaks while docs still join wrapped text', () => {
    const source = 'First\r\n**bold** and *italic*\n\n- One\n- Two';
    const normal = parseMarkdown(source);
    const announcement = parseMarkdown(source, { preserveLineBreaks: true });
    const [paragraph, list] = announcement.blocks;
    assert.equal(paragraph.type, 'paragraph');
    assert.deepEqual(paragraph.children, [
        { type: 'text', value: 'First\n' },
        { type: 'strong', children: [{ type: 'text', value: 'bold' }] },
        { type: 'text', value: ' and ' },
        { type: 'emphasis', children: [{ type: 'text', value: 'italic' }] },
    ]);
    assert.equal(list.type, 'list');
    assert.equal(list.items.length, 2);
    assert.equal(normal.blocks[0].type, 'paragraph');
    assert.deepEqual(normal.blocks[0].children[0], { type: 'text', value: 'First ' });
});

test('linked images, balanced URLs, bold italics, and strikethrough are parsed as nodes', () => {
    const [link] = parseInline('[![Print](images/art.png)](https://example.com/print_(U1))');
    assert.equal(link.type, 'link');
    assert.equal(link.href, 'https://example.com/print_(U1)');
    assert.equal(link.children[0].type, 'image');
    assert.equal(link.children[0].src, 'images/art.png');
    assert.equal(link.children[0].alt, 'Print');
    const [bracketed] = parseInline('[![Print](<images/first print.png>)](<https://example.com/>)');
    assert.equal(bracketed.type, 'link');
    assert.equal(bracketed.href, 'https://example.com/');
    assert.equal(bracketed.children[0].type, 'image');
    assert.equal(
        announcementImage(bracketed.children[0].src),
        new URL('images/first%20print.png', NOTIFICATIONS_URL).href
    );
    const [both, , deleted] = parseInline('***Details*** ~~Old~~');
    assert.equal(both.type, 'strong');
    assert.equal(both.children[0].type, 'emphasis');
    assert.equal(deleted.type, 'strikethrough');
});

test('bracketed image URLs tolerate spaces and malformed input falls back to alt text', () => {
    const [invalid] = parseInline('![Preview](< //>)');
    assert.equal(invalid.type, 'image');
    assert.equal(announcementImage(invalid.src), null);
    const [image] = parseInline('![Print](<https://example.com/first print.png>)');
    assert.equal(image.type, 'image');
    assert.equal(announcementImage(image.src), 'https://example.com/first%20print.png');
});

test('only HTTPS links and images or image paths in the notifications branch can load', () => {
    const url = 'https://example.com/guide?printer=U1&layers=4#setup';
    assert.equal(announcementLink(url), url);
    assert.equal(announcementImage(url), url);
    assert.equal(
        announcementImage('./images/First print.png'),
        new URL('images/First%20print.png', NOTIFICATIONS_URL).href
    );
    assert.equal(announcementLink('images/print.png'), null);
    for (const invalid of [
        '',
        '/',
        'http://example.com/foo',
        'javascript:alert(1)',
        'data:text/html,test',
        'file:///local',
        'https://',
        'https://user@host/path',
        '//example.com/a',
        ' //',
        '../other/print.png',
        '%2e%2e/not-the-feed',
        'https://test.com/\nabc',
        'https://example.com\\abc',
        '\u0000//[',
    ]) {
        assert.equal(announcementLink(invalid), null, invalid);
        assert.equal(announcementImage(invalid), null, invalid);
    }
});
