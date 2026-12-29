// Turns a messy one-line note into items: who it is about, what kind it is, and whether to follow up.
// Plain rules, no AI. When unsure it returns a plain note with no follow-up.
import { findDate, addDays, fromISO, toISO } from './dates.js';

export const KINDS = {
  plan: 'Plan', like: 'Likes', dislike: 'Dislikes', gift: 'Gift given', idea: 'Gift idea', fact: 'About them', note: 'Note',
};
export const FOLLOW_UP_DAYS = 14;

// ---------- names ----------
export const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").toLowerCase().replace(/\s+/g, ' ').trim();
const setOf = (s) => new Set(s.trim().split(/\s+/));

// First names that are also everyday words: only a match when capitalised.
const WORDY = setOf(`will mark may june april august march grace rose hope faith joy art bill pat drew chase grant summer autumn dawn
 rob sue gene frank dean guy rich long van song young sky star angel king prince major miles max ray sunny penny ginger olive ivy lily
 violet daisy iris holly heather amber ruby pearl crystal jade destiny harmony melody charity christian chance hunter carter cooper
 forest river brook brooks lane wade cliff glen nick dick peg josh jean basil sage reed trip ace buddy case jack gay bob don ken stew
 herb skip tab wren robin finn paris london austin jordan china asia savannah georgia virginia carolina dakota sydney`);
const FUNCTION_WORDS = setOf('an do my so he in can see me no to at on is it be we go ha she they the and her him his');
const MONTH_NAMES = setOf('april may june august march jan');

const NAMES = setOf(`aaron abby abigail adam adrian aiden alan albert alejandro alex alexa alexander alexandra alexis alice alicia allison
 alyssa amanda amber amy ana andrea andrew andy angela anita ann anna anne annie anthony antonio ariana arthur ashley audrey austin ava
 barbara becca becky ben benjamin beth betty bill billy blake bob bobby brad bradley brandon brenda brett brian brianna brittany brooke
 bruce bryan caleb cameron carl carla carlos carmen carol caroline carolyn casey catherine cathy chad charles charlie charlotte chelsea
 cheryl chloe chris christian christina christine christopher cindy claire clara cody cole colin connor corey courtney craig crystal curtis
 cynthia daisy dan dana daniel danielle danny dave david dawn dean debbie deborah debra denise dennis derek diana diane diego dominic
 donald donna doug douglas dylan ed eddie edward elena eli elijah elizabeth ella ellen emily emma eric erica erik erin ethan eva evan
 evelyn faith felix fiona frank fred gabby gabriel gary george gina glenn gloria grace greg gregory hailey hannah harold harry heather
 heidi helen henry holly ian isaac isabel isabella ivan jack jackie jackson jacob jade jaime jake james jamie jan jane janet janice jared
 jasmine jason javier jay jean jeff jeffrey jen jenna jennifer jenny jeremy jerry jesse jessica jill jim jimmy jo joan joanna joe joel
 john johnny jon jonathan jordan jorge jose joseph josh joshua joy joyce juan judith judy julia julian julie justin karen kate katherine
 kathleen kathy katie kayla keith kelly ken kendra kenneth kevin kim kimberly kristen kristin kyle lance larry laura lauren leah lee leo
 leon leslie liam lillian lily linda lindsay lindsey lisa liz logan lori louis lucas lucy luis luke lynn madison marcus margaret maria
 marie marilyn mario marissa mark martha martin mary mason matt matthew max maya megan melanie melissa mia michael michelle miguel mike
 mitch molly monica morgan nancy naomi natalie nate nathan neil nicholas nick nicole nina noah nora oliver olivia omar oscar owen pam
 pamela patricia patrick patty paul paula pedro peggy penny pete peter phil philip phillip priya rachel ralph randy ray raymond rebecca
 renee ricardo richard rick ricky riley rob robert roberto robin roger ron ronald rosa rose ross roy russell ruth ryan sam samantha samuel
 sandra sandy sara sarah scott sean sergio seth shane shannon sharon shawn sheila shelby sierra simon sofia sophia sophie spencer stacy
 stan stephanie stephen steve steven stuart sue susan sydney tammy tanya tara taylor ted teresa terry thomas tiffany tim timothy tina todd
 tom tommy toni tony tracy travis trevor tyler valerie vanessa veronica vicki victor victoria vince vincent wayne wendy wesley will
 william willie wyatt xavier zach zachary zoe`);
const RELATIVES = setOf('mom mum mommy dad daddy grandma grandpa grandmother grandfather nana papa granny');
const NOT_NAMES = setOf(`i we he she they it you this that these those the a an my our his her their its everyone everybody someone somebody
 nobody who what when where why how there here today tomorrow tonight yesterday next last dinner lunch breakfast coffee drinks work party
 trip birthday gift idea need needs should must maybe also and but or so if for from with just really ask remember remind tell call text
 email get got gave met saw buy send bring check loves likes hates wants is was has had not no yes thing things work job dog cat kids`);
const VERBISH = /^(?:,|(?:is|was|has|had|loves?|likes?|hates?|works?|worked|lives?|moved|moving|going|wants?|needs|just|got|gets|starts?|starting|started|plays?|said|says|told|mentioned|can't|doesn't|didn't|isn't|will|might|and|&|enjoys|prefers|recently|graduated|graduates|getting|looking|traveling|visiting|expecting|training)\b|['’]s\b)/i;
const BEFORE_NAME = /(?:\b(?:met|gave|with|for|told|saw|got|bought|sent|call|text|ask|named|called)|^|[,;.])\s*$/i;

/** Every way each person can be written, looked up by folded text. */
export function buildIndex(people) {
  const index = new Map();
  const add = (key, id, strong) => {
    key = fold(key);
    if (!key) return;
    const e = index.get(key) || { strong: new Set(), weak: new Set() };
    e[strong ? 'strong' : 'weak'].add(id);
    index.set(key, e);
  };
  for (const p of people) {
    if (p.deleted) continue;
    const parts = p.name.trim().split(/\s+/);
    add(p.name, p.id);
    add(parts[0], p.id);
    if (parts.length > 1) {
      const last = parts[parts.length - 1];
      add(`${parts[0]} ${last}`, p.id);
      add(`${parts[0]} ${last[0]}`, p.id);
    }
    for (const n of p.nicknames || []) add(n, p.id, true);
  }
  return index;
}

function tokens(text) {
  return [...text.matchAll(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)].map((m) => {
    const poss = /['’]s?$/i.exec(m[0]);
    const word = poss ? m[0].slice(0, poss.index) : m[0];
    return { raw: m[0], word, start: m.index, end: m.index + word.length, rawEnd: m.index + m[0].length, possessive: !!poss };
  });
}

/** Finds known people in the text: [{ids, start, end, possessive, word}] */
export function findPeople(text, index) {
  const t = tokens(text), found = [];
  for (let i = 0; i < t.length; i++) {
    for (let n = Math.min(4, t.length - i); n > 0; n--) {
      const last = t[i + n - 1];
      if (n > 1 && !/^[\s.]+$/.test(text.slice(t[i].rawEnd, t[i + 1].start))) continue;
      const entry = index.get(fold([...t.slice(i, i + n - 1).map((x) => x.raw), last.word].join(' ')));
      if (!entry) continue;
      const key = fold(t[i].word), before = text.slice(0, t[i].start);
      if (n === 1) {
        const caps = /^\p{Lu}/u.test(t[i].word);
        if ((WORDY.has(key) || FUNCTION_WORDS.has(key)) && !caps) continue;
        if (FUNCTION_WORDS.has(key) && i === 0) continue;
        if (MONTH_NAMES.has(key) && (/\b(in|by|until|till|this|next|last|early|mid|late|of|during|since|around|before|after)[ -]$/i.test(before)
          || /^\s*\d/.test(text.slice(last.end)))) continue;
      }
      const ids = [...(entry.strong.size ? entry.strong : entry.weak)];
      found.push({ ids, start: t[i].start, end: last.end, possessive: last.possessive, word: text.slice(t[i].start, last.end) });
      i += n - 1;
      break;
    }
  }
  return found;
}

/** Guesses a name that is not saved yet, so the app can offer to add it. */
export function guessNewName(text, known = []) {
  const t = tokens(text);
  for (let i = 0; i < t.length; i++) {
    const { word, start, end, rawEnd } = t[i], key = fold(word);
    if (known.some((k) => start < k.end && end > k.start)) continue;
    const before = text.slice(0, start), after = text.slice(end);
    if (RELATIVES.has(key)) {
      if (/(?:['’]s|\b(?:his|her|their|the|a|your|whose))\s+(?:\w+\s+)?$/i.test(before)) continue;
      return { name: word[0].toUpperCase() + word.slice(1), start };
    }
    if (!/^\p{Lu}/u.test(word) || NOT_NAMES.has(key)) continue;
    const isName = NAMES.has(key) && !(MONTH_NAMES.has(key) && /\b(in|by|next|last|this|until|since)\s$/i.test(before));
    const looksLikeOne = i === 0 ? VERBISH.test(after.trimStart()) && !/(ed|ing)$/.test(key) && word.length > 1
      : BEFORE_NAME.test(before) && /\b(met|gave|named|called|told|saw)\s*$/i.test(before);
    if (!isName && !looksLikeOne) continue;
    let name = word;
    const nx = t[i + 1];
    if (nx && rawEnd === end && text.slice(end, nx.start) === ' ' && /^\p{Lu}/u.test(nx.word) && !NOT_NAMES.has(fold(nx.word)) && !findDate(`on ${nx.word}`)) name += ` ${nx.word}`;
    return { name, start };
  }
  return null;
}

// ---------- kinds ----------
const RE = {
  dislike: /\b(hates?|dislikes?|detests?|despises?|loathes?|can(?:'t| ?not) (?:stand|eat|have|do)|(?:doesn't|does not|don't|do not|didn't|did not|never) (?:really |even )?(?:like|love|eat|drink|enjoy|care for)|not (?:a |a big |a huge |really a )?(?:fan of|into)|isn't (?:a (?:big |huge )?fan|into)|allerg(?:ic|y|ies)|avoids|pet peeve|intolerant)\b/i,
  idea: /\b(gift ideas?|present ideas?|(?:would|'d) (?:really )?(?:love|like) (?:an?|the|some|to (?:get|have|own))\b|(?:has been|been) (?:wanting|eyeing)|wants (?:an?|some|new|the)\b|(?:could|should) (?:get|buy|give) (?:her|him|them)|needs a new)/i,
  like: /\b(loves?|likes|really like|enjoys?|adores?|favou?rites?|fave|(?:is|really|super|so|big|very|gotten|getting) into|obsessed with|(?:big |huge )?fan of|prefers|collects|crazy about|they like)\b/i,
  fact: /\b(works? (?:at|in|for|as|with)|worked (?:at|in|for|as)|lives? (?:in|at|with|near)|moved (?:to|from)|is from|grew up|born|(?:is|got) (?:married|divorced|vegan|vegetarian|single)|married to|dating|(?:has|have) (?:an?|two|three|four|five|\d+|twin) |husband|wife|partner|boyfriend|girlfriend|fianc[eé]e?|(?:his|her|their|the) (?:son|daughter|kids?|dog|cat|brother|sister|mom|dad)|birthday|bday|anniversary|studied|majored|went to school|graduated from|speaks|plays|name is|named|is an? )/i,
};
const FUTURE = /\b(going to|gonna|(?:she|he|they|it|we)'ll|will (?:be|have|start|go|get|move|visit|take|travel|come|find|hear|know|try|leave|run)|plan(?:s|ning)? (?:to|on|a|for)|about to|start(?:s|ing) (?:an?|new|her|his|their|at|college|school|work|grad|on|in)|moving|looking (?:for|to|into|at)|applying|applied|waiting (?:to|on|for)|expecting|pregnant|due|trying (?:to|for)|hoping|wants to|getting married|engaged|wedding|thinking (?:about|of)|considering|training for|studying for|upcoming|coming up|soon|travel(?:l?ing|s)|visiting|flying|headed to|heading to|leaving|job hunting|house hunting|closing on|graduat(?:es|ing)|retir(?:es|ing)|launching|interview(?:s|ing)?|surgery|appointment|exam|finals|biopsy|test results|court date|audition|in the hospital|recovering|follow ?up|ask (?:about|how|her|him|them|if)|check in|check on|going (?:on|through|back|away)|trip|vacation|marathon)\b/i;
const FIRM_FUTURE = /\b(going to|gonna|'ll|will be|plan(?:s|ning)? to|about to|next|upcoming|coming up|tomorrow|soon|follow ?up|ask (?:about|how|her|him|them|if))\b/i;
const PAST = /\b(yesterday|last (?:night|week|weekend|month|year|spring|summer|fall|winter|sunday|monday|tuesday|wednesday|thursday|friday|saturday|january|february|march|april|may|june|july|august|september|october|november|december|christmas|xmas)|ago|went|was|were|had|visited|finished|came|took|did|got back|just got|since|graduated|ran|used to|moved|passed)\b/i;
const HABIT = /\b(every|always|usually|often|each|(?:sun|mon|tues|wednes|thurs|fri|satur)days)\b/i;

const GIVE = 'gave|gifted|bought|got|sent|made|knit(?:ted)?|baked|mailed';
const NOT_GIFT = /\b(number|email|e-mail|text|link|photos?|pictures?|invite|invitation|message|ride|call|heads up|advice|directions|update|address|hug|hard time)\b/i;

/** `masked` has names replaced by ␣-padded "@", so "gave Sarah a scarf" reads "gave @ a scarf". */
function isGift(masked) {
  const m = new RegExp(`(^|\\b(?:i|we|also|and|just)\\s+|[,;]\\s*)(${GIVE})\\s+(.*)`, 'i').exec(masked);
  if (!m || NOT_GIFT.test(m[3])) return false;
  const rest = m[3];
  if (/^(?:her|him|them|@|(?:my )?(?:mom|mum|dad|grandma|grandpa|sister|brother|wife|husband))\b|^@/i.test(rest)) return true;
  return /\bfor\s+(?:her|him|them|@)/i.test(rest) || /^gave|gifted$/i.test(m[2]);
}

function classify(raw, spans, offset, now) {
  // Hide people so "April" or "Will" is not read as a month or a verb.
  let masked = raw;
  for (const s of spans) {
    const a = s.start - offset, b = s.end - offset;
    if (a >= 0 && b <= raw.length) masked = masked.slice(0, a) + '@'.padEnd(b - a, ' ') + masked.slice(b);
  }
  masked = masked.replace(/[’‘]/g, "'");
  const flat = masked.replace(/\s+/g, ' ').trim();
  const date = findDate(masked, now);
  const when = date && { start: date.start, end: date.end };
  const past = PAST.test(flat) && !FIRM_FUTURE.test(flat);
  const out = (kind, extra) => ({ kind, when: null, followUp: false, ...extra });

  // "Sarah's birthday is May 5" and "Sarah born 5/12/1990"
  if (date?.day && /^(?:@\s*(?:'s?)?|(?:her|his|their))\s*(?:birthday|bday|b-day)\s*(?:is|:|-|=|on)*\s*(?:on )?/i.test(flat)
    && !/\b(party|dinner|trip|brunch|lunch|drinks)\b/i.test(flat)) {
    return out('fact', { birthday: { month: date.month, day: date.day, year: date.year && date.year < now.getFullYear() ? date.year : null } });
  }
  if (date?.day && /^(?:@\s*)?(?:was |is )?born (?:on )?/i.test(flat)) {
    return out('fact', { birthday: { month: date.month, day: date.day, year: date.year && date.year <= now.getFullYear() ? date.year : null } });
  }
  if (isGift(flat)) return out('gift');
  if (RE.dislike.test(flat)) return out('dislike');
  if (RE.idea.test(flat)) return out('idea');
  if (RE.like.test(flat)) return out('like');
  if (!past && !HABIT.test(flat) && (FUTURE.test(flat) || date)) {
    const dateOnly = !!date && flat.replace(/\b(on|in|at|by|this|the)\b/gi, '').replace(/[@\s]/g, '').length <= masked.substr(date.index, date.length).replace(/\s/g, '').length + 1;
    return out('plan', { when, followUp: true, dateOnly });
  }
  if (RE.fact.test(flat)) return out('fact');
  return out(null);
}

// ---------- splitting ----------
const STARTER = '(?:(?:she|he|they|i|we|also|is|really|just)\\s+)*(?:loves?|likes|hates?|dislikes|enjoys|prefers|gave|bought|works|lives|going to|moving|allergic|wants|can\'t|doesn\'t|planning)\\b';
const SPLIT = new RegExp(`[,;\\n]+\\s*|[.!?]+(?:\\s+|$)|\\s+(?:and|but)\\s+(?=${STARTER})`, 'gi');

function segments(text) {
  const out = [];
  let at = 0;
  for (const m of text.replace(/’/g, "'").matchAll(SPLIT)) {
    if (m.index > at) out.push([at, m.index]);
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push([at, text.length]);
  return out;
}

/** The person a clause is about, plus anyone joined to them with "and" or a comma. */
function subject(text, spans) {
  if (!spans.length) return null;
  const atStart = text.slice(0, spans[0].start).trim() === '';
  const first = atStart ? 0 : Math.max(0, spans.findIndex((s) => !s.possessive));
  const group = [spans[first]];
  for (let i = first + 1; i < spans.length; i++) {
    if (!/^\s*(?:,|and|&|\+|,\s*and)\s*$/i.test(text.slice(spans[i - 1].end, spans[i].start))) break;
    group.push(spans[i]);
  }
  const clash = group.find((s) => s.ids.length > 1);
  if (clash) return { personIds: group.filter((s) => s.ids.length === 1).map((s) => s.ids[0]), candidates: clash.ids, asked: clash.word };
  return { personIds: [...new Set(group.map((s) => s.ids[0]))] };
}

const tidy = (s) => s.replace(/^[\s,;.\-–:]+|[\s,;]+$/g, '').replace(/\s+/g, ' ');

/**
 * parseNote(text, index, {now, personId}) ->
 *   {text, items: [{text, personIds, kind, when, followUp: {due, done}|null, birthday?, candidates?, asked?}], newName}
 */
export function parseNote(input, index, { now = new Date(), personId = null } = {}) {
  let text = input.trim();
  const forced = text.startsWith('!');
  if (forced) text = text.replace(/^!+\s*/, '');
  if (!text) return { text: '', items: [], newName: null };

  const spans = findPeople(text, index);
  const within = (a, b) => spans.filter((s) => s.start >= a && s.end <= b);
  const label = (a, b) => classify(text.slice(a, b), within(a, b), a, now);

  // Clauses that say nothing on their own ("mushrooms", "Friday", "Oregon") stay with their neighbour.
  const parts = [];
  let lead = null;
  for (const [a, b] of segments(text)) {
    const c = label(a, b), alone = c.kind && !c.dateOnly;
    if (!alone && parts.length) parts[parts.length - 1][1] = b;
    else if (!alone) lead ??= a;
    else { parts.push([lead ?? a, b]); lead = null; }
  }
  if (!parts.length) parts.push([0, text.length]);

  const guess = personId ? null : guessNewName(text, spans);
  // A new name at the very start beats someone mentioned later: "Mike, from Jen's party".
  const newFirst = guess && guess.start === 0 && spans[0]?.start !== 0;

  let who = personId ? { personIds: [personId] } : newFirst ? { personIds: [] } : null;
  const items = parts.map(([a, b], i) => {
    const c = label(a, b);
    if (!personId && !(newFirst && i === 0)) who = subject(text.slice(a, b), within(a, b).map((s) => ({ ...s, start: s.start - a, end: s.end - a }))) || who;
    const follow = forced ? i === 0 || c.followUp : c.followUp;
    const when = c.when || (forced && i === 0 ? pick(findDate(text.slice(a, b), now)) : null);
    return {
      text: tidy(text.slice(a, b)),
      kind: c.kind || (forced && i === 0 ? 'plan' : 'note'),
      personIds: who?.personIds || [],
      when,
      followUp: follow ? { due: dueFor(when, now), done: false } : null,
      ...(c.birthday && { birthday: c.birthday }),
      ...(who?.candidates && { candidates: who.candidates, asked: who.asked }),
    };
  });
  // "Moving in May, Sarah said": use a name that turns up later for earlier clauses.
  const later = items.find((i) => i.personIds.length || i.candidates);
  if (later && !newFirst) for (const i of items) {
    if (i.personIds.length || i.candidates) break;
    i.personIds = later.personIds;
    if (later.candidates) Object.assign(i, { candidates: later.candidates, asked: later.asked });
  }
  return { text, items, newName: items.some((i) => !i.personIds.length && !i.candidates) ? guess?.name ?? null : null };
}
const pick = (d) => d && { start: d.start, end: d.end };

/** The day after something happens, or two weeks out when there is no date. */
export function dueFor(when, now = new Date()) {
  return toISO(when ? addDays(fromISO(when.end), 1) : addDays(now, FOLLOW_UP_DAYS));
}

/** Drops the person's own name from the front, for lists on their page. */
export function shortText(item, person) {
  let s = item.text;
  if (person) {
    const names = [person.name, person.name.split(/\s+/)[0], ...(person.nicknames || [])].sort((a, b) => b.length - a.length);
    for (const n of names) {
      if (fold(s).startsWith(fold(n)) && /^(?:,?\s+(?!and\b|&)|,|:)/.test(s.slice(n.length))) { s = s.slice(n.length).replace(/^[\s,:]+/, ''); break; }
    }
  }
  return s ? s[0].toUpperCase() + s.slice(1) : item.text;
}
