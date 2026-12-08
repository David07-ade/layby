import { Link } from "react-router-dom";
import { Accordion } from "../components/Accordion";
import { LearnHead } from "../components/Learn";
import { FAQ } from "../content/faq";

export function Faq() {
  return (
    <div>
      <LearnHead
        title="Questions and answers"
        sub={
          <>
            Plain answers about paying in parts with Layby. For the exact rules, see the <Link className="link text-sea" to="/spec">spec</Link>; for building on it, the{" "}
            <Link className="link text-sea" to="/docs">docs</Link>.
          </>
        }
      />
      <div className="max-w-4xl">
        <Accordion items={FAQ} first={0} />
      </div>
    </div>
  );
}
