// The satellites on the arc and the order of the channel groups. The channels are in channels.js.
const SATS = [
  { id: 'nilesat', name: 'Nilesat', deg: -7, place: '7° west', sky: ['#17346F', '#4676A8', '#EDAA78'] },
  { id: 'hotbird', name: 'Hotbird', deg: 13, place: '13° east', sky: ['#0D2658', '#2A6295', '#9CC3CC'] },
  { id: 'astra1', name: 'Astra 1', deg: 19.2, place: '19.2° east', sky: ['#0A1E4A', '#1D4F83', '#6BA3BF'] },
  { id: 'astra2', name: 'Astra 2', deg: 28.2, place: '28.2° east', sky: ['#08183D', '#163F6E', '#417FA6'] },
  { id: 'turksat', name: 'Türksat', deg: 42, place: '42° east', sky: ['#06112E', '#0F2C57', '#285C88'] },
];
const GROUPS = ['News', 'Films and series', 'Sport', 'Music', 'Kids', 'Culture and documentary', 'General', 'Faith', 'Shopping'];
