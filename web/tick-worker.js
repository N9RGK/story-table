// A steady clock for the GM's game simulation. Timers in a worker keep running when the GM's tab is in the
// background, where the page's own timers are slowed down to once a second or less.
let timer = 0;
onmessage = e => { clearInterval(timer); if (e.data > 0) timer = setInterval(() => postMessage(0), e.data); };
