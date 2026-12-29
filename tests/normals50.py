"""Run with Python Playwright to read back the actual GLSL vertex normals."""
from playwright.sync_api import sync_playwright
from pathlib import Path
import shutil
shader = Path("src/metal.ts").read_text().split("/*glsl*/`")[1].split("`")[0].replace("${SEALED}","4.2")
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--no-sandbox','--enable-unsafe-swiftshader','--disable-dev-shm-usage'])
    page=b.new_page()
    result=page.evaluate('''source=>{
        const gl=document.createElement('canvas').getContext('webgl2')
        const program=gl.createProgram()
        function compile(type,text){
          const s=gl.createShader(type)
          gl.shaderSource(s,text);gl.compileShader(s)
          if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s))
          gl.attachShader(program,s)
        }
        compile(gl.VERTEX_SHADER,`#version 300 es
          #define attribute in
          #define varying out
          #define SHELL 1
          #define PANEL_COUNT 1
          precision highp float;
          in vec3 position,normal;
          in vec2 uv;
          uniform mat3 normalMatrix;
          uniform mat4 modelViewMatrix,projectionMatrix;
        `+source)
        compile(gl.FRAGMENT_SHADER,`#version 300 es
          precision highp float;
          out vec4 color;
          void main(){color=vec4(1.);}
        `)
        gl.transformFeedbackVaryings(program,['n'],gl.INTERLEAVED_ATTRIBS)
        gl.linkProgram(program)
        if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program))
        gl.useProgram(program)
        const N=8192,array=new Float32Array(N*3)
        for(let i=0;i<N;i++)array.set([Math.cos(i*.23),Math.sin(i*.23),Math.cos(i*.89)],3*i)
        const attrib=gl.getAttribLocation(program,'normal')
        gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
        gl.bufferData(gl.ARRAY_BUFFER,array,gl.STATIC_DRAW)
        gl.enableVertexAttribArray(attrib);gl.vertexAttribPointer(attrib,3,gl.FLOAT,false,0,0)
        const uniform=name=>gl.getUniformLocation(program,name)
        gl.uniform4f(uniform('transform[0]'),0,0,0,1.06)
        gl.uniform2f(uniform('radial[0]'),1.06,1.06)
        gl.uniform4f(uniform('orientation[0]'),0,.70710678,0,.70710678)
        gl.uniformMatrix3fv(uniform('normalMatrix'),false,[1,0,0,0,1,0,0,0,1])
        const output=gl.createBuffer()
        gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER,output)
        gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER,array.byteLength,gl.STREAM_READ)
        gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER,0,output)
        gl.enable(gl.RASTERIZER_DISCARD)
        gl.beginTransformFeedback(gl.POINTS);gl.drawArrays(gl.POINTS,0,N);gl.endTransformFeedback()
        gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER,0,array)
        let deviation=0
        for(let i=0;i<N;i++)deviation=Math.max(deviation,Math.abs(1-Math.hypot(...array.subarray(i*3,i*3+3))))
        return {N,deviation,error:gl.getError()}
    }''',shader)
    print(result)
    assert result['error']==0 and result['deviation']<.001
    b.close()
