"""A limited, local stdio MCP bridge for the headless Blender production job."""
import asyncio,sys,subprocess,importlib.util
from pathlib import Path
from mcp.server.fastmcp import FastMCP
from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client

folder = Path(__file__).resolve().parent
server = FastMCP('avenboom-blender-headless')

@server.tool()
def blender_job(stage: str) -> str:
    """Run one fixed Blender task. Stages: master, validate, render, web."""
    entry = {'master':'build_master.py','validate':'validate.py','render':'render.py','web':'../../tools/forge.py'}[stage]
    cmd = [sys.executable,'-u',str(folder/entry)]
    if importlib.util.find_spec('bpy') is None:
        cmd = ['blender','-b','-t','2','--factory-startup','--python-exit-code','1','-P',str(folder/entry),'--']
    if stage=='web': cmd.append('--mark50')
    result = subprocess.run(cmd,cwd=folder.parents[1],
                            stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,timeout=1500)
    if result.returncode: raise RuntimeError(result.stdout[-1800:])
    return '\n'.join(s for s in result.stdout.splitlines() if s.startswith('AVENBOOM '))

async def run(stages):
    params=StdioServerParameters(command=sys.executable,args=[str(Path(__file__).resolve())])
    async with stdio_client(params) as (reader,writer), ClientSession(reader,writer) as client:
        info=await client.initialize()
        print(info.serverInfo.name,[t.name for t in (await client.list_tools()).tools],flush=True)
        for stage in stages:
            result=await client.call_tool('blender_job',{'stage':stage})
            for item in result.content: print(item.text,flush=True)
            if result.isError: return 1

if __name__=='__main__':
    if len(sys.argv)==1: server.run()
    else: sys.exit(asyncio.run(run(sys.argv[1:])))
