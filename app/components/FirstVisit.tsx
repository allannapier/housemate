import GeminiNote from "./GeminiNote";
import Icon from "./Icon";
import Logo from "./Logo";

interface Props {
  /** Sign out, or leave the demo. */
  account: React.ReactNode;
  /** Back to the rooms being shown. */
  onRooms: () => void;
  onAdd: () => void;
  onTour: () => void;
  onExample: () => void;
}

export default function FirstVisit({ account, onRooms, onAdd, onTour, onExample }: Props) {
  return (
    <div className="screen">
      <header className="bar">
        <Logo />
        <div className="actions">
          <button className="textbtn" onClick={onRooms}>Rooms</button>
          {account}
        </div>
      </header>
      <main className="welcome">
        <div className="photo hero">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="cover" src="/example/documents.svg" alt="An open documents drawer" />
          <span className="tag" style={{ left: 16, top: 40 }}><i />Passports</span>
          <span className="tag" style={{ right: 16, top: 124 }}><i />Birth certificates</span>
          <span className="tag" style={{ left: 40, bottom: 20 }}><i />Car logbook</span>
        </div>
        <div className="centred">
          <h1>Snap it now.<br />Find it later.</h1>
          <p className="muted">A drawer, the boiler, the fuse box. Showhome reads the photo and remembers what’s there.</p>
          <GeminiNote />
        </div>
      </main>
      <footer className="dock plain">
        <button className="btn" onClick={onAdd}>
          <Icon name="camera" />
          Add a photo
        </button>
        <button className="btn sec" onClick={onTour}>
          <Icon name="video" />
          Film my home
        </button>
        <button className="textbtn" onClick={onExample}>See an example home</button>
      </footer>
    </div>
  );
}
