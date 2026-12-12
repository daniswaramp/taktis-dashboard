import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildMemberPresenceList,
  formatMemberName,
  getMemberInitials,
} from '../src/lib/presence';

describe('presence helpers', () => {
  it('formats member names and initials cleanly from emails', () => {
    assert.equal(formatMemberName('rina.sari@taktis.id'), 'Rina Sari');
    assert.equal(formatMemberName('danis_amp+work@taktis.id'), 'Danis Amp Work');
    assert.equal(formatMemberName('pemilik@taktis.id'), 'Pemilik');

    assert.equal(getMemberInitials('rina.sari@taktis.id'), 'RS');
    assert.equal(getMemberInitials('pemilik@taktis.id'), 'PE');
    assert.equal(getMemberInitials('a@taktis.id'), 'A');
  });

  it('merges registered accounts with presence state, deduplicates case-insensitively, and sorts online/current first', () => {
    const list = buildMemberPresenceList(
      ['budi@taktis.id', 'pemilik@taktis.id', 'rina.sari@taktis.id'],
      {
        'RINA.SARI@taktis.id': [
          {
            email: 'rina.sari@taktis.id',
            activeView: 'page',
            pageId: 'pg-1',
            pageTitle: 'Roadmap',
            onlineAt: '2026-12-12T10:00:00.000Z',
          },
        ],
        'pemilik@taktis.id': [
          {
            email: 'pemilik@taktis.id',
            activeView: 'tasks',
            pageId: null,
            pageTitle: null,
            onlineAt: '2026-12-12T10:05:00.000Z',
          },
        ],
      },
      'Pemilik@taktis.id',
    );

    assert.equal(list.length, 3);
    // Online current user first, then online peer, then offline registered user
    assert.equal(list[0].email, 'pemilik@taktis.id');
    assert.equal(list[0].isCurrentUser, true);
    assert.equal(list[0].online, true);
    assert.equal(list[0].activeView, 'tasks');
    assert.equal(list[0].pageId, null);

    assert.equal(list[1].email, 'rina.sari@taktis.id');
    assert.equal(list[1].isCurrentUser, false);
    assert.equal(list[1].online, true);
    assert.equal(list[1].activeView, 'page');
    assert.equal(list[1].pageId, 'pg-1');
    assert.equal(list[1].pageTitle, 'Roadmap');

    assert.equal(list[2].email, 'budi@taktis.id');
    assert.equal(list[2].online, false);
    assert.equal(list[2].activeView, null);
  });

  it('uses latest presence metadata when a member has multiple tabs open and honours selfTracked', () => {
    const list = buildMemberPresenceList(
      ['budi@taktis.id', 'rina@taktis.id'],
      {
        'rina@taktis.id': [
          {
            email: 'rina@taktis.id',
            activeView: 'home',
            pageId: null,
            pageTitle: null,
            onlineAt: '2026-12-12T09:00:00.000Z',
          },
          {
            email: 'rina@taktis.id',
            activeView: 'page',
            pageId: 'pg-9',
            pageTitle: 'Client Deck',
            onlineAt: '2026-12-12T09:15:00.000Z',
          },
        ],
      },
      'budi@taktis.id',
      true,
    );

    assert.equal(list[0].email, 'budi@taktis.id');
    assert.equal(list[0].online, true);
    assert.equal(list[1].email, 'rina@taktis.id');
    assert.equal(list[1].pageId, 'pg-9');
    assert.equal(list[1].pageTitle, 'Client Deck');
  });
});
