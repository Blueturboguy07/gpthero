// Original example drafts with planted mistakes, for the landing page cards. No real people or sources.

export interface StudioExample {
  key: string;
  label: string;
  title: string;
  text: string;
}

export const GRAMMAR_EXAMPLES: StudioExample[] = [
  {
    key: "lab-report",
    label: "Lab report",
    title: "Effect of light on seed growth",
    text: `In this experiment we wanted to find out if the amount of light effect how fast bean seeds grows. We planted twelve seeds in three groups of four. The first group were kept in full sunlight, the second group was kept in partial shade and the third group was kept in a dark cupboard for the hole two weeks.

The results shows that the seeds in full sunlight grew the tallest, with an average height of 9 centimeters. Its interesting that the seeds in the dark also grew, but they was pale and thin. Due to the fact that we only used four seeds in each group, it is possible that the results may possibly be effected by chance. In the future we would use more seeds and measure them everyday at the same time.`,
  },
  {
    key: "college-essay",
    label: "College essay",
    title: "The bicycle shop",
    text: `When I was fifteen, I started working at a small bicycle shop near my house. At first I thought the job would be easy, I would just pump tires and sweep the floor. However the owner, a quiet man who have repaired bikes for thirty years, had other plans for me.

He teached me how to true a wheel, how to listen for a worn bearing and how to explain a repair to a customer who were upset. I learned that fixing something is not only about the tools, it is about patience. There was many days when I wanted to quit because I could not get a brake to line up correct.

Now, when I face a difficult problem in school or in life, I think about that shop. I slow down, I look at each part and I ask myself what is really broken. That lesson have shaped who I am more then any class I has taken.`,
  },
];

/** Drafts in the style that language models often produce (written for GPTHero), for the AI vocabulary card. */
export const VOCAB_EXAMPLES: StudioExample[] = [
  {
    key: "product-update",
    label: "Product update",
    title: "Quarterly product update",
    text: `In today's fast-paced digital landscape, our team remains committed to delivering seamless experiences for every customer. This quarter, we embarked on a journey to streamline onboarding and enhance the overall user experience.

The new setup flow underscores our dedication to simplicity. It not only reduces the time to first value but also fosters a deeper sense of trust. Furthermore, our revamped dashboard provides a holistic view of key metrics, empowering teams to make informed decisions.

Moving forward, we will continue to leverage customer feedback as a pivotal driver of innovation. Together, we can navigate the evolving needs of our users and unlock new possibilities.`,
  },
  {
    key: "history-essay",
    label: "History essay",
    title: "The printing press",
    text: `The invention of the printing press stands as a testament to human ingenuity. It played a pivotal role in shaping the intellectual landscape of early modern Europe, fostering the rapid spread of ideas across borders.

Moreover, the press served as a catalyst for profound social change. By making books more affordable, it empowered a growing middle class and laid the groundwork for widespread literacy. This intricate interplay between technology and society highlights the multifaceted nature of historical progress.

In conclusion, the printing press was not merely a tool but a transformative force. Its enduring legacy continues to resonate in our digital age, underscoring the importance of access to information.`,
  },
];

/** Drafts for the expert feedback card (written for GPTHero). */
export const FEEDBACK_EXAMPLES: StudioExample[] = [
  {
    key: "cover-letter",
    label: "Cover letter",
    title: "Cover letter: junior data analyst",
    text: `Dear Hiring Manager,

I am writing to apply for the Junior Data Analyst position at Brightwater Foods. I have always been passionate about data and I think I would be a great fit for your team.

In my last role at a regional grocery chain, I built a weekly sales dashboard in Excel that the store managers used to plan orders. After we started using it, spoilage of fresh produce went down by about 12 percent over six months. I also cleaned and merged three years of loyalty card data so that the marketing team could compare promotions.

I am a hard worker and a team player who is detail oriented. I know SQL, Excel and some Python, and I am currently taking an online course in statistics.

Thank you for your time and consideration. I look forward to hearing from you.

Sincerely,
Jordan`,
  },
  {
    key: "blog-post",
    label: "Blog post",
    title: "Why we stopped using stand-up meetings",
    text: `Why we stopped using stand-up meetings

For three years our team met every morning at 9:30 for a fifteen-minute stand-up. Last spring we stopped. Here is what happened.

The meetings had grown to thirty minutes. Half of the updates were for one person, and the people who worked late in the day had to stop their best hours to attend. We tried a written update in our team chat instead: three lines, posted any time before noon.

After two months, we measured. Meeting time went down by about ten hours per person per month. The number of blocked tasks did not go up. Two people said they now read the updates more carefully because they can do it when it suits them.

It is not perfect. New team members miss the daily face time, so we added a short video call on Mondays. If your stand-ups feel long, try a written week and see what you learn.`,
  },
];
