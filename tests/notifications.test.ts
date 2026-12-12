import assert from 'node:assert/strict';
import test from 'node:test';
import { isActive, parseNotificationFeed } from '../src/lib/notifications.ts';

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
