// Example texts for the plagiarism checker. "Plagiarized" copies a public-domain NASA page
// (science.nasa.gov, "What Is Climate Change?", a work of the US government). "Mixed" adds that
// page's paragraphs to text written for GPTHero. "Original" is written for GPTHero.

export interface PlagiarismExample {
  key: "plagiarized" | "mixed" | "original";
  label: string;
  text: string;
}

export const PLAGIARISM_EXAMPLES: PlagiarismExample[] = [
  {
    key: "plagiarized",
    label: "Plagiarized",
    text: `Climate change is a long-term change in the average weather patterns that have come to define Earth's local, regional and global climates. These changes have a broad range of observed effects that are synonymous with the term.

Changes observed in Earth's climate since the mid-20th century are driven by human activities, particularly fossil fuel burning, which increases heat-trapping greenhouse gas levels in Earth's atmosphere, raising Earth's average surface temperature. Natural processes, which have been overwhelmed by human activities, can also contribute to climate change, including internal variability and external forcings.

Scientists use observations from the ground, air, and space, along with computer models, to monitor and study past, present, and future climate change. Climate data records provide evidence of climate change key indicators, such as global land and ocean temperature increases; rising sea levels; ice loss at Earth's poles and in mountain glaciers; frequency and severity changes in extreme weather such as hurricanes, heatwaves, wildfires, droughts, floods, and precipitation; and cloud and vegetation cover changes.`,
  },
  {
    key: "mixed",
    label: "Mixed",
    text: `When my grandmother talks about the winters of her childhood, she describes snowdrifts that reached the kitchen windows and a lake that froze hard enough for the whole town to skate on it until March. Last year the same lake barely froze at all, and the ice fishing huts never went out.

Global warming is the long-term heating of Earth's surface observed since the pre-industrial period (between 1850 and 1900) due to human activities, primarily fossil fuel burning, which increases heat-trapping greenhouse gas levels in Earth's atmosphere. Since the pre-industrial period, human activities are estimated to have increased Earth's global average temperature by about 1 degree Celsius (1.8 degrees Fahrenheit), a number that is currently increasing by more than 0.2 degrees Celsius (0.36 degrees Fahrenheit) per decade.

Stories like hers are not data, but they are how most of us first notice that something has shifted. The numbers explain the scale of the change; the stories explain why people care about it.`,
  },
  {
    key: "original",
    label: "Original",
    text: `Our school garden started as a single raised bed behind the gym, built from leftover lumber and soil that a parent dropped off in his pickup truck. Nobody expected much from it. The first season we planted far too many zucchini and not nearly enough of anything else, and by August the hallway outside the science room smelled like a farmers market.

What surprised me was how the garden changed the way people talked to each other. Students who never spoke in class argued about whether the beans needed more shade. A teacher who usually ate lunch alone started coming out to check the tomatoes. By the second year we had a watering schedule, a compost bin made from pallets, and a waiting list of classes that wanted a bed of their own.

The lesson I took from it is small but real: give people a shared problem that is slow, physical and a little bit messy, and they will often solve it together.`,
  },
];
