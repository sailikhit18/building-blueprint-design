import {createServer} from "node:http";
import {readFile} from "node:fs/promises";
import {extname} from "node:path";

const types = {".html":"text/html", ".css":"text/css", ".js":"text/javascript", ".svg":"image/svg+xml"};
const root = new URL(".", import.meta.url);
createServer(async (request,response) => {
  const {pathname} = new URL(request.url,"http://localhost");
  const file = pathname === "/" ? "index.html" : pathname.slice(1);
  const type = types[extname(file)];
  if (!type || !/^(?:[a-z-]+\.html|sw\.js|(?:js|css)\/[a-z0-9-]+\.(?:js|css|svg))$/.test(file)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const data = await readFile(new URL(file,root));
    response.writeHead(200,{"Content-Type":type+"; charset=utf-8"}).end(data);
  } catch { response.writeHead(404).end(); }
}).listen(4173,"localhost",() => console.log("Blueprint Designer is open at http://localhost:4173"));
