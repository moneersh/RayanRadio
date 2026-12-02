import fs from 'node:fs/promises';
import path from 'node:path';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';

const out = path.dirname(new URL(import.meta.url).pathname);
const specs = JSON.parse(await fs.readFile(path.join(out, 'schedule-data.json'), 'utf8'));
const wb = Workbook.create();
const layout = [];
const widths = [110, 80, 80, 225, 190, 390, 145];
const letters = ['A','B','C','D','E','F','G'];
for (const spec of specs) {
  const sh = wb.worksheets.add(spec.name);
  sh.showGridLines = true;
  const s = {name:spec.name,lang:spec.lang,sections:[]};
  sh.getRange('A2').values = [[spec.title]];
  sh.getRange('A3').values = [[spec.timezone]];
  sh.getRange('A4').values = [[spec.legend]];
  let row = 6;
  for (const section of spec.sections) {
    const titleRow = row++;
    sh.getRange(`A${titleRow}`).values = [[section.title]];
    if (section.intro) {
      sh.getRange(`A${row}`).values = [[section.intro]];
      sh.getRange(`A${row}:G${row}`).format.rowHeightPx = 24;
      row++;
    }
    const headerRow = row++;
    sh.getRange(`A${headerRow}:G${headerRow}`).values = [spec.headers];
    const startRow = row;
    sh.getRange(`A${row}:G${row+section.rows.length-1}`).values = section.rows;
    for (const values of section.rows) {
      const lineCounts = values.map((value, col) => {
        if (value === null || typeof value !== 'string') return 1;
        const chars = Math.max(6, Math.floor(widths[col]/(spec.lang==='ar'?7.3:6.5)));
        return value.split('\n').reduce((n, line)=>n+Math.max(1,Math.ceil(line.length/chars)),0);
      });
      const lines = Math.max(...lineCounts);
      sh.getRange(`A${row}:G${row}`).format.rowHeightPx = Math.max(44, 12+lines*19);
      row++;
    }
    s.sections.push({title:section.title,titleRow,headerRow,startRow,endRow:row-1});
    row++;
  }
  s.sourceTitleRow = row;
  sh.getRange(`A${row}`).values = [[spec.sourceTitle]];
  row++;
  for (const src of spec.sources) {
    sh.getRange(`A${row}:G${row}`).values = [[src[0],null,null,src[1],src[2],src[3],null]];
    sh.getRange(`A${row}:G${row}`).format.rowHeightPx = 62;
    row++;
  }
  s.reviewRow = row;
  sh.getRange(`A${row}`).values = [[spec.review]];
  s.lastRow = row;
  const used = sh.getRange(`A1:G${row}`);
  used.format.font = {name:'Arial',size:11,color:'#000000'};
  used.format.verticalAlignment = 'center';
  used.format.horizontalAlignment = spec.lang==='ar'?'right':'left';
  used.format.wrapText = true;
  sh.getRange('A2:G4').format.wrapText = false;
  sh.getRange('A2:G4').format.horizontalAlignment = 'left';
  sh.getRange('A2:G2').format.font = {name:'Arial',size:16,bold:true};
  sh.getRange('A2:G2').format.rowHeightPx = 34;
  sh.getRange('A3:G4').format.rowHeightPx = 25;
  sh.getRange('A3:G4').format.font = {name:'Arial',size:11};
  sh.getRange('A4:G4').format.font = {name:'Arial',size:10};
  for (let c=0;c<7;c++) sh.getRange(`${letters[c]}1:${letters[c]}${row}`).format.columnWidthPx = widths[c];
  for (const sec of s.sections) {
    sh.getRange(`A${sec.titleRow}:G${sec.titleRow}`).format = {
      font:{name:'Arial',size:12,bold:true},wrapText:false,rowHeightPx:30,horizontalAlignment:'left',
      borders:{bottom:{style:'thin',color:'#BFBFBF'}}
    };
    if (sec.headerRow>sec.titleRow+1) {
      sh.getRange(`A${sec.titleRow+1}:G${sec.headerRow-1}`).format.wrapText=false;
      sh.getRange(`A${sec.titleRow+1}:G${sec.headerRow-1}`).format.horizontalAlignment='left';
    }
    sh.getRange(`A${sec.headerRow}:G${sec.headerRow}`).format = {
      fill:'#EEEEEE',font:{name:'Arial',size:11,bold:true},
      horizontalAlignment:'center',verticalAlignment:'center',wrapText:true,rowHeightPx:44
    };
    sh.getRange(`B${sec.startRow}:C${sec.endRow}`).setNumberFormat('hh:mm');
    sh.getRange(`B${sec.startRow}:C${sec.endRow}`).format.horizontalAlignment='center';
    sh.getRange(`G${sec.startRow}:G${sec.endRow}`).format.font = {name:'Arial',size:10};
  }
  sh.getRange(`A${s.sourceTitleRow}:G${s.sourceTitleRow}`).format = {
    font:{name:'Arial',size:12,bold:true},wrapText:false,rowHeightPx:30,horizontalAlignment:'left',
    borders:{bottom:{style:'thin',color:'#BFBFBF'}}
  };
  sh.getRange(`A${s.reviewRow}:G${s.reviewRow}`).format.wrapText = false;
  sh.getRange(`A${s.reviewRow}:G${s.reviewRow}`).format.horizontalAlignment='left';
  sh.getRange(`A${s.reviewRow}:G${s.reviewRow}`).format.font={name:'Arial',size:10};
  sh.getRange(`A${s.reviewRow}:G${s.reviewRow}`).format.rowHeightPx=30;
  sh.freezePanes.freezeRows(7);
  layout.push(s);
}
wb.recalculate();
console.log((await wb.inspect({kind:'sheet',include:'id,name',maxChars:1500})).ndjson);
console.log((await wb.inspect({kind:'table',range:`'Weekly Schedule'!A7:G16`,include:'values,formulas',tableMaxRows:10,tableMaxCols:7,maxChars:3500})).ndjson);
console.log((await wb.inspect({kind:'match',searchTerm:'#REF!|#DIV/0!|#VALUE!|#NAME\\?|#NUM!|#NULL!',options:{useRegex:true,maxResults:20},summary:'Final error check',maxChars:1000})).ndjson);
for (const [i,s] of layout.entries()) {
  const top = await wb.render({sheetName:s.name,range:'A1:G16',scale:1,format:'png'});
  await fs.writeFile(path.join(out,`preview-${i+1}-weekly.png`),new Uint8Array(await top.arrayBuffer()));
  const music = await wb.render({sheetName:s.name,range:'A18:G29',scale:1,format:'png'});
  await fs.writeFile(path.join(out,`preview-${i+1}-music.png`),new Uint8Array(await music.arrayBuffer()));
}
await fs.writeFile(path.join(out,'layout.json'),JSON.stringify(layout,null,2));
const xlsx = await SpreadsheetFile.exportXlsx(wb);
await xlsx.save(path.join(out,'Rayan-FM-90.2-Weekly-Schedule.xlsx'));
console.log(JSON.stringify({saved:path.join(out,'Rayan-FM-90.2-Weekly-Schedule.xlsx'),layout}));
