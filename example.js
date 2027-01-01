// Shown to people with an empty notebook and labelled as an example. Never saved.
export const example = {
  id: 'example', title: 'Last digit of a big power', created: 0, status: 'stuck',
  level: 0, reached: 0, streak: 0, finishedAt: 0, masteredAt: 0, due: 0, takeaway: '', history: [], doubts: [],
  problemPhotos: [], workPhotos: [], note: "Didn't know what to do with the remainder.",
  problem: 'What is the last digit of $7^{2026}$?',
  topic: 'Number Theory', mistake: 'Dead End', tricks: ['Find a Repeating Cycle', 'Test Small Cases'], tags: ['LastDigit'],
  lines: [
    { text: '$7,\\ 49,\\ 343,\\ 2401$', mark: 'right' },
    { text: 'last digits $7, 9, 3, 1$ then it repeats', mark: 'right' },
    { text: '$2026 \\div 4 = 506$ remainder $2$', mark: 'right' },
    { text: '2 left over, so go 2 back from the end: $3$', mark: 'fork' },
    { text: 'answer $3$ ??', mark: 'after' },
  ],
  right: [
    'Writing out small powers was the right opening. Four of them were enough to see the repeat.',
    'Dividing 2026 by 4 is the step that makes the huge exponent harmless.',
  ],
  fork: {
    what: 'You counted the remainder backwards from the end of the cycle.',
    why: 'After 506 full cycles you are standing at the start of a fresh one, so leftovers cannot be counted from its end.',
  },
  hint: 'Try your remainder rule on $7^6$. It also leaves remainder 2, and you can check it by hand.',
  nextLine: '$7^{2026}$ and $7^2$ sit at the same spot in the cycle.',
  shortcut: '$7^2 = 49$ is one less than a multiple of 10. Raise it to the 1013th power, an odd number, and the result is still one less than a multiple of 10.',
  steps: [
    'Your list gives the cycle $7, 9, 3, 1$, which has length 4.',
    '$2026 = 4 \\cdot 506 + 2$, so 506 whole cycles pass and 2 more steps remain.',
    'Count forward from the start of the cycle: first $7$, second $9$.',
    'So $7^{2026}$ ends in the same digit as $7^2 = 49$.',
  ],
  answer: '$9$',
  trick: 'When exponents look huge, test $n = 1, 2, 3, 4$ to find a repeating cycle.',
  trap: 'Watch out for counting a remainder from the wrong end of the cycle.',
  twin: {
    problem: 'What is the last digit of $3^{50}$?',
    hint: 'List the last digits of $3^1$ to $3^4$ first.',
    steps: ['The last digits repeat as $3, 9, 7, 1$.', '$50 = 4 \\cdot 12 + 2$, so take the second one.'],
    answer: '$9$',
  },
};
