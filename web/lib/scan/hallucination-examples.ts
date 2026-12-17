// Sample texts for the Hallucination Detector tab of the scanner card.
// Original text written for GPTHero. "Human generated sources" cites real,
// well-known papers; "AI generated sources" cites references that do not exist.

export interface SourceExample {
  key: string;
  label: string;
  tone: "ai" | "human";
  text: string;
}

export const HALLUCINATION_EXAMPLES: SourceExample[] = [
  {
    key: "ai-sources",
    label: "AI generated sources",
    tone: "ai",
    text: `Detecting machine-written prose has become a central problem for educators. Early studies showed that synthetic essays carry a measurable "neural signature" in their word choice (Thompson & Alvarez, 2021). Later work reported that perplexity drifts upward as students edit model output by hand, which makes the drift a useful signal for teachers (Nakamura et al., 2022). Some authors argue that authorship itself will need a new legal definition within a decade (Fischer, 2020).

References

Thompson, R., & Alvarez, M. (2021). Neural signatures of synthetic prose. Journal of Computational Linguistics Review, 14(3), 211-229. https://doi.org/10.5555/jclr.2021.0143

Nakamura, H., Bell, S., & Okafor, D. (2022). Perplexity drift in classroom essays. Proceedings of the International Conference on Educational Data Systems, 88-97.

Fischer, L. (2020). Large language models and the future of authorship. Cambridge Digital Press.`,
  },
  {
    key: "human-sources",
    label: "Human generated sources",
    tone: "human",
    text: `Modern language models are built on the transformer, an architecture that replaced recurrence with attention (Vaswani et al., 2017). Pre-training a bidirectional transformer on large amounts of unlabeled text and then fine-tuning it produced strong results on many language tasks (Devlin et al., 2019). The same models can be used to spot their own output: one zero-shot method compares the probability of a passage with the probability of small rewrites of it (Mitchell et al., 2023).

References

Vaswani, A., Shazeer, N., Parmar, N., Uszkoreit, J., Jones, L., Gomez, A. N., Kaiser, L., & Polosukhin, I. (2017). Attention is all you need. Advances in Neural Information Processing Systems, 30. arXiv:1706.03762

Devlin, J., Chang, M.-W., Lee, K., & Toutanova, K. (2019). BERT: Pre-training of deep bidirectional transformers for language understanding. Proceedings of NAACL-HLT 2019, 4171-4186. https://doi.org/10.18653/v1/N19-1423

Mitchell, E., Lee, Y., Khazatsky, A., Manning, C. D., & Finn, C. (2023). DetectGPT: Zero-shot machine-generated text detection using probability curvature. Proceedings of ICML 2023. arXiv:2301.11305`,
  },
];
