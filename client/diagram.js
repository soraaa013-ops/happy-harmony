async function drawDiagram(source) {
  const view=document.getElementById('result');
  try {
    if (!source || source.length>32000) throw Error();
    mermaid.initialize({startOnLoad:false,securityLevel:'strict',maxTextSize:32000,maxEdges:500,suppressErrorRendering:true});
    const result=await mermaid.render('happy-diagram',source);
    view.innerHTML=result.svg;
  } catch {view.textContent='无法绘制此图表，请返回消息查看源码。';}
}
window.drawHappyDiagram=drawDiagram;
if(location.hash) {
  try {void drawDiagram(decodeURIComponent(location.hash.slice(1)));}
  catch {document.getElementById('result').textContent='图表内容无效';}
}
