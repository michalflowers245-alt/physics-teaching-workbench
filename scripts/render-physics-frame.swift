import AppKit
import CoreGraphics
import CoreText
import Foundation

let args=CommandLine.arguments
guard args.count==3 else{
  fputs("Usage: render-physics-frame.swift TOPIC OUTPUT.png\n",stderr)
  exit(2)
}

let topic=String(args[1].prefix(16))
let outputURL=URL(fileURLWithPath:args[2])
let width=1920,height=1080
let colorSpace=CGColorSpaceCreateDeviceRGB()
guard let context=CGContext(data:nil,width:width,height:height,bitsPerComponent:8,bytesPerRow:0,
  space:colorSpace,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue) else{
  fputs("Cannot create drawing surface.\n",stderr);exit(1)
}

func color(_ hex:UInt32,alpha:CGFloat=1)->CGColor{
  CGColor(red:CGFloat((hex>>16)&0xff)/255,green:CGFloat((hex>>8)&0xff)/255,
    blue:CGFloat(hex&0xff)/255,alpha:alpha)
}
func roundedPath(_ rect:CGRect,radius:CGFloat)->CGPath{
  CGPath(roundedRect:rect,cornerWidth:radius,cornerHeight:radius,transform:nil)
}
func fillRoundedRect(_ rect:CGRect,radius:CGFloat,fill:CGColor){
  context.addPath(roundedPath(rect,radius:radius));context.setFillColor(fill);context.fillPath()
}
func strokeRoundedRect(_ rect:CGRect,radius:CGFloat,lineWidth:CGFloat,stroke:CGColor){
  context.addPath(roundedPath(rect,radius:radius));context.setLineWidth(lineWidth);context.setStrokeColor(stroke);context.strokePath()
}
func line(_ points:[CGPoint],width:CGFloat,stroke:CGColor){
  guard let first=points.first else{return}
  context.beginPath();context.move(to:first);for point in points.dropFirst(){context.addLine(to:point)}
  context.setLineWidth(width);context.setLineCap(.round);context.setLineJoin(.round);context.setStrokeColor(stroke);context.strokePath()
}
func text(_ value:String,x:CGFloat,y:CGFloat,size:CGFloat,fontName:String,fill:CGColor){
  let font=CTFontCreateWithName(fontName as CFString,size,nil)
  let attributes:[NSAttributedString.Key:Any]=[
    NSAttributedString.Key(kCTFontAttributeName as String):font,
    NSAttributedString.Key(kCTForegroundColorAttributeName as String):fill
  ]
  let line=CTLineCreateWithAttributedString(NSAttributedString(string:value,attributes:attributes))
  context.textPosition=CGPoint(x:x,y:y);CTLineDraw(line,context)
}

let gradientColors=[color(0xE9FCFF),color(0xE9FFF4)] as CFArray
let gradient=CGGradient(colorsSpace:colorSpace,colors:gradientColors,locations:[0,1])!
context.drawLinearGradient(gradient,start:CGPoint(x:0,y:0),end:CGPoint(x:0,y:height),options:[])

context.setFillColor(color(0x42AFCB,alpha:0.22))
for x in stride(from:24,through:width-24,by:28){
  for y in stride(from:24,through:height-24,by:28){
    context.fillEllipse(in:CGRect(x:CGFloat(x),y:CGFloat(y),width:1.6,height:1.6))
  }
}

strokeRoundedRect(CGRect(x:18,y:18,width:1884,height:1044),radius:38,lineWidth:4,stroke:color(0x27ACD5,alpha:0.98))
strokeRoundedRect(CGRect(x:30,y:30,width:1860,height:1020),radius:31,lineWidth:1.5,stroke:color(0x85DDE5,alpha:0.98))
let housing=CGRect(x:82,y:96,width:1756,height:888)
context.saveGState()
context.setShadow(offset:CGSize(width:0,height:-5),blur:22,color:color(0x42809A,alpha:0.17))
context.addPath(roundedPath(housing,radius:30));context.setFillColor(color(0xFFFFFF));context.fillPath()
context.restoreGState()
strokeRoundedRect(housing,radius:30,lineWidth:3.5,stroke:color(0x27A9D4,alpha:0.98))
strokeRoundedRect(CGRect(x:90,y:104,width:1740,height:872),radius:24,lineWidth:1.5,stroke:color(0x8EE2D2,alpha:0.98))

context.saveGState();context.translateBy(x:60,y:1020);context.rotate(by:-0.3)
for size in [28.0,42.0,56.0]{
  context.setStrokeColor(color(0x20AFCB,alpha:0.92));context.setLineWidth(2.2)
  context.strokeEllipse(in:CGRect(x:-size/2,y:-size/5,width:size,height:size*0.4))
}
context.setFillColor(color(0xFF775A));context.fillEllipse(in:CGRect(x:13,y:7,width:7,height:7))
context.setFillColor(color(0xFFC62E));context.fillEllipse(in:CGRect(x:-17,y:-12,width:6,height:6))
context.setFillColor(color(0x0EBAA1));context.fillEllipse(in:CGRect(x:-3,y:-3,width:6,height:6))
context.restoreGState()

fillRoundedRect(CGRect(x:1832,y:1008,width:18,height:25),radius:5,fill:color(0xFFD45C))
strokeRoundedRect(CGRect(x:1832,y:1008,width:18,height:25),radius:5,lineWidth:1.5,stroke:color(0xF39A2E))
var upperWave=[CGPoint]()
for i in 0...24{upperWave.append(CGPoint(x:CGFloat(1794+i*4),y:CGFloat(1001)+sin(CGFloat(i)*0.45)*3.5))}
line(upperWave,width:2.2,stroke:color(0x13B6C2))
line([CGPoint(x:1841,y:1050),CGPoint(x:1841,y:1039),CGPoint(x:1837,y:1044)],width:2.2,stroke:color(0xFF6C65))
line([CGPoint(x:1841,y:1039),CGPoint(x:1845,y:1044)],width:2.2,stroke:color(0xFF6C65))
var lowerWave=[CGPoint]()
for i in 0...72{lowerWave.append(CGPoint(x:CGFloat(306+i*18),y:CGFloat(58)+sin(CGFloat(i)*0.15)*7))}
line(lowerWave,width:2.2,stroke:color(0x15BFAE,alpha:0.86))
context.setFillColor(color(0xFFC62E));context.fillEllipse(in:CGRect(x:273,y:54,width:7,height:7))
context.setFillColor(color(0xFF775A));context.fillEllipse(in:CGRect(x:1592,y:63,width:6,height:6))

fillRoundedRect(CGRect(x:119,y:996,width:250,height:38),radius:19,fill:color(0xCEF5FF))
strokeRoundedRect(CGRect(x:119,y:996,width:250,height:38),radius:19,lineWidth:1.3,stroke:color(0x74D3ED))
text("初中物理小课堂",x:143,y:1008,size:17,fontName:"PingFangSC-Semibold",fill:color(0x145F7D))
fillRoundedRect(CGRect(x:1482,y:996,width:300,height:38),radius:19,fill:color(0xFFE79A))
strokeRoundedRect(CGRect(x:1482,y:996,width:300,height:38),radius:19,lineWidth:1.3,stroke:color(0xF4C84A))
text(topic,x:1510,y:1008,size:15,fontName:"PingFangSC-Medium",fill:color(0x70500C))
text("看图理思路 · 一步一步做题",x:123,y:53,size:11,fontName:"PingFangSC-Medium",fill:color(0x39788E))
for (x,y,dotColor) in [
  (48.0,1008.0,color(0xFF775A)),(1872.0,72.0,color(0xFFC62E)),
  (48.0,72.0,color(0x16B8D0)),(1872.0,1008.0,color(0x35C9A7))
]{context.setFillColor(dotColor);context.fillEllipse(in:CGRect(x:x,y:y,width:9,height:9))}

// Leave the lesson area transparent so the original recording sits above this fixed frame.
context.clear(CGRect(x:112,y:124,width:1696,height:832))
guard let image=context.makeImage() else{
  fputs("Could not encode frame PNG.\n",stderr);exit(1)
}
let bitmap=NSBitmapImageRep(cgImage:image)
guard let png=bitmap.representation(using:.png,properties:[:]) else{
  fputs("Could not encode frame PNG.\n",stderr);exit(1)
}
do{try png.write(to:outputURL,options:.atomic)}catch{
  fputs("Could not write frame PNG: \(error)\n",stderr);exit(1)
}
print("Wrote \(outputURL.path) (\(width)x\(height))")
