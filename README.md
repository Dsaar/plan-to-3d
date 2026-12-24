# Plan to 3D

Turns a DWG floor plan into an editable 2D plan and a matching 3D model, in the browser.

    npm install
    npm run dev

Run the tests with `npm test`.

## Stages

1. Open a DWG in the browser, off the main thread.
2. Unpack every symbol into plain lines and draw the plan, with pan and zoom.