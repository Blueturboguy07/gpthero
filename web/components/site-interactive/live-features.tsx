import { FileAudio, LineChart, MonitorUp, ScanText } from "lucide-react";

const CARDS = [
  { icon: MonitorUp, title: "Share a tab or use your microphone", text: "Check a lecture or a call in your browser, or the room around you." },
  { icon: FileAudio, title: "A live transcript with timestamps", text: "Speech appears line by line. Lines that read as AI are highlighted." },
  { icon: LineChart, title: "A score that updates as you listen", text: "Each check adds a point to the Score Over Time chart." },
  { icon: ScanText, title: "One final scan", text: "Stop runs one final scan of the full transcript. The session stays in this browser tab. It is not added to your scans." },
];

export function LiveFeatures() {
  return (
    <section className="container-page py-16 md:py-20">
      <div className="grid gap-6 border-t border-gray-100 pt-14 lg:grid-cols-2">
        <h2 className="text-[30px] font-[510] leading-9 tracking-[-1px] text-strong md:text-[36px] md:leading-[40px]">AI detection that keeps up with the conversation</h2>
        <p className="text-body-md text-muted lg:pt-1">
          GPTHero turns speech into text on your device and checks the transcript every 850 characters. When you stop, it scans the whole session.
        </p>
      </div>
      <div className="mt-10 grid gap-4 md:grid-cols-2">
        {CARDS.map((c) => (
          <div key={c.title} className="overflow-hidden rounded-xl border border-gray-100 bg-white">
            <div className="flex h-[150px] items-center justify-center bg-sand-dark/60 [background-image:radial-gradient(#d6d3c8_1px,transparent_1px)] [background-size:14px_14px]">
              <c.icon className="size-10 text-green-500" strokeWidth={1.5} />
            </div>
            <div className="border-t border-gray-75 p-5">
              <h3 className="text-[15px] font-semibold text-ink">{c.title}</h3>
              <p className="mt-1 text-sm text-muted">{c.text}</p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
