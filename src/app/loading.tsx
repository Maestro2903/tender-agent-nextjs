import { Waking } from "@/components/Waking";

/** Only the first visit sees this: the frame itself is waiting for the server. */
export default function Loading() {
  return <Waking />;
}
