// scripts/tour.js
//
// The video everyone starts on, with its summary already written: NASA's Tour of
// the Moon. The walkthrough shows it before any AI is connected, so its first
// summary costs nothing and can't fail. Written by hand from the captions.

export const TOUR = {
  id: 'nr5Pj6GQL2o',
  title: 'Tour of the Moon in 4K',
  seconds: 296,
  // What transcriptShape() makes of its captions.
  words: 650,
  shape: [
    0, 0, 0.1, 1, 0.89, 0.8, 0.75, 0.72, 0.67, 0.57, 0.64, 0.79, 0.63, 0.52, 0.57, 0.68, 0.56,
    0.47, 0.45, 0.41, 0.41, 0.53, 0.7, 0.51, 0.24, 0.45, 0.72, 0.66, 0.42, 0.66, 0.95, 0.56,
    0.33, 0.07, 0.07, 0.63, 0.64, 0.79, 0.84, 0.57, 0.57, 0.57, 0.57, 0.55, 0.55, 0.8, 1, 0.76,
    0.71, 0.72, 0.79, 0.63, 0.34, 0.62, 1, 0.97, 0.23, 0.34, 0.4, 0.48, 0.9, 0.71, 0.61, 0.64,
    0.66, 0.67, 0.68, 0.47, 0.23, 0.23, 0.23, 0.23
  ],
  text: `>One spacecraft has mapped the Moon so closely that you can see where astronauts left their lander.
>Craters at the South Pole are among the coldest places ever measured, and may hold water ice. [0:59]
>Near the North Pole, peaks in almost constant sunlight could power future missions. [4:15]
#The edge and the far side
[0:26] - Orientale Basin: A giant crater on the line between the near side and the far side. Gravity measurements show how the ground beneath it is built.
[0:50] - South Pole: Hardly any direct sunlight reaches it. The highlighted spots may be water ice.
[1:15] - Shackleton Crater: 21 kilometers wide, 4 deep, and dark inside. A laser drew this map of it.
[1:27] - South Pole-Aitken Basin: The largest known impact crater in the Earth-Moon system, 2,500 kilometers across and 13 deep.
#The side you know
[2:06] - Tycho Crater: About 100 million years old. A 100-meter boulder sits on its central peak, and nobody knows how it got there.
[2:45] - Aristarchus Plateau: Bright enough to see with the naked eye. Its minerals tell the story of the Moon's volcanoes.
#Where people went, and may go next
[3:21] - Apollo 17 Landing Site: A valley deeper than the Grand Canyon. The path the astronauts took over three days is drawn on it.
[4:01] - North Pole: Some spots are always in shadow, others almost always in sunlight.
@term [0:43] GRAIL: Two NASA spacecraft that flew around the Moon in 2012, one behind the other, to map its gravity.
@term [1:06] LOLA: The laser on NASA's Moon orbiter. It times the light's trip down and back to measure height.
@term [2:53] plagioclase: A pale mineral. The Moon's bright highlands are mostly made of it.`,
  // Each point is a place: where the light lands and the Moon turns to.
  stops: [
    { name: 'Orientale Basin', sec: 26, time: '0:26', lat: -19.4, lon: -92.8 },
    { name: 'South Pole', sec: 50, time: '0:50', lat: -89, lon: 0 },
    { name: 'Shackleton Crater', sec: 75, time: '1:15', lat: -89.7, lon: 0 },
    { name: 'South Pole-Aitken Basin', sec: 87, time: '1:27', lat: -53, lon: -169 },
    { name: 'Tycho Crater', sec: 126, time: '2:06', lat: -43.3, lon: -11.4 },
    { name: 'Aristarchus Plateau', sec: 165, time: '2:45', lat: 23.7, lon: -47.4 },
    { name: 'Apollo 17 Landing Site', sec: 201, time: '3:21', lat: 20.2, lon: 30.8 },
    { name: 'North Pole', sec: 241, time: '4:01', lat: 89, lon: 0 }
  ]
};
