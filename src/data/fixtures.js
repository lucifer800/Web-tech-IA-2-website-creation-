// `key` is the calendar day in India, in the same YYYY-MM-DD form the server
// groups published fixtures by. It is what lets the grid open on today's tab
// whether it is showing the real draw or this provisional list -- without it
// the fallback always opened on Day 1, including on the Thursday of the fest.
export const dayLabels = [
  { label: 'Day 1', date: '09 Feb · Opening', key: '2027-02-09' },
  { label: 'Day 2', date: '10 Feb · Wed', key: '2027-02-10' },
  { label: 'Day 3', date: '11 Feb · Thu', key: '2027-02-11' },
  { label: 'Day 4', date: '12 Feb · Fri', key: '2027-02-12' },
  { label: 'Day 5', date: '13 Feb · Closing', key: '2027-02-13' },
];

export const fixtures = [
  [
    { time: '08:00', sport: 'Ceremony', match: 'Torch run & opening ceremony', venue: 'Main Ground' },
    { time: '10:00', sport: 'Football', match: 'PDEU vs Nirma University', venue: 'Football Ground' },
    { time: '11:30', sport: 'Chess', match: 'Rounds 1–2 · Mixed team', venue: 'Seminar Hall' },
    { time: '14:00', sport: 'Basketball', match: 'DAU vs IIT Gandhinagar', venue: 'Basketball Court' },
    { time: '17:00', sport: 'Cricket', match: 'Ahmedabad Univ. vs GNLU', venue: 'Cricket Ground' },
  ],
  [
    { time: '09:00', sport: 'Badminton', match: 'Women · Round of 16', venue: 'Indoor Sports Complex' },
    { time: '11:00', sport: 'Kabaddi', match: 'PDEU vs LDCE', venue: 'Kabaddi Court' },
    { time: '14:00', sport: 'Volleyball', match: 'Women · Quarterfinals', venue: 'Volleyball Court' },
    { time: '16:00', sport: 'Tug of War', match: 'Men · Knockouts', venue: 'Main Ground' },
  ],
  [
    { time: '09:00', sport: 'Athletics', match: '100m / 400m heats', venue: 'Track' },
    { time: '11:00', sport: 'Rifle Shooting', match: '10m Air Rifle · Qualification', venue: 'Shooting Range' },
    { time: '14:00', sport: 'Frisbee', match: 'Pool matches', venue: 'Main Ground' },
    { time: '17:00', sport: 'Football', match: 'Quarterfinals', venue: 'Football Ground' },
  ],
  [
    { time: '09:00', sport: 'Pickleball', match: 'Doubles · Round robin', venue: 'Pickleball Courts' },
    { time: '10:00', sport: 'Table Tennis', match: 'Men · Semifinals', venue: 'Indoor Sports Complex' },
    { time: '11:00', sport: 'Athletics', match: 'Finals · Relay', venue: 'Track' },
    { time: '15:00', sport: 'Basketball', match: 'Semifinals', venue: 'Basketball Court' },
  ],
  [
    { time: '10:00', sport: 'Volleyball', match: 'Finals', venue: 'Volleyball Court' },
    { time: '14:00', sport: 'Football', match: 'Final', venue: 'Football Ground' },
    { time: '18:00', sport: 'Ceremony', match: 'Closing ceremony & Energy Cup trophy', venue: 'Main Ground' },
  ],
];

export const sportOptions = [
  'All sports', 'Ceremony', 'Cricket', 'Football', 'Athletics', 'Kabaddi',
  'Tug of War', 'Frisbee', 'Basketball', 'Volleyball', 'Pickleball',
  'Lawn Tennis', 'Badminton', 'Table Tennis', 'Chess', 'Rifle Shooting',
];
