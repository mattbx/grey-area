// main.ts - the face page's one entry: the styles, then each part in the order the old page
// loaded them as separate <script type="module"> tags (face, files, grid, arc, status).
// Each part finds its own elements in index.html and starts itself.
import "./style.css";
import "./face";
import "./files";
import "./grid";
import "./arc";
import "./status";
