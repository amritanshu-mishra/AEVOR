import {test} from 'node:test';import assert from 'node:assert/strict';
import {periodBounds,shiftPeriod,aggregate} from '../static/study-reports.js';
import {studyDay,preferences,duration} from '../static/preferences.js';
import {splitSegments} from '../static/timer.js';
test('calendar boundaries and week preference',()=>{assert.deepEqual(periodBounds('2028-02-20','month'),['2028-02-01','2028-02-29']);assert.deepEqual(periodBounds('2026-12-01','week'),['2026-11-30','2026-12-06']);assert.deepEqual(periodBounds('2026-12-01','week','sunday'),['2026-11-29','2026-12-05']);assert.equal(shiftPeriod('2026-12-31','month',1),'2027-01-01');});
test('study day splits at chosen rollover',()=>{const a=new Date(2026,11,1,3,30).getTime(),b=new Date(2026,11,1,4,30).getTime();assert.equal(studyDay(a,4),'2026-11-30');assert.deepEqual(splitSegments([[a,b]],4),{'2026-11-30':1800000,'2026-12-01':1800000});});
test('reports use actual data and exclude other periods',()=>{const rows=[{date:'2026-12-01',subject:'s',minutes:30},{date:'2026-12-01',subject:'s',minutes:15},{date:'2026-12-01',subject:'t',minutes:10},{date:'2026-11-01',subject:'s',minutes:99}];assert.deepEqual(aggregate(rows,'2026-12-01','2026-12-31').rows,[['s',45],['t',10]]);assert.equal(duration(1.5,true),'0h 1m 30s');assert.equal(preferences(null).sharePresence,false);});
