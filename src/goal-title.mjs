export const MAX_GOAL_TITLE_LENGTH = 144;

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function goalTitleLength(title) {
  return Array.from(segmenter.segment(title.trim())).length;
}

export function hasMeasurableTarget(title) {
  return /\p{Nd}|\b(?:daily|weekly|monthly|every (?:day|week|month|year)|by (?:the end of|next (?:week|month|year)|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?))\b/iu.test(title);
}
