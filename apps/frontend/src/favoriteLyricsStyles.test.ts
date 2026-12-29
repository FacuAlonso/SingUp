import {expect,it} from 'vitest';
import {parseFavoriteLyricsStyles} from './useFavoriteLyricsStyles';

it('keeps only known styles, without duplicates or outdated presets',()=>{
  expect(parseFavoriteLyricsStyles(['radiance','impact','radiance','big',null,25,'constructor','diamond'])).toEqual(['radiance','impact','diamond']);
  expect(parseFavoriteLyricsStyles(null)).toEqual([]);expect(parseFavoriteLyricsStyles({impact:true})).toEqual([]);
});
