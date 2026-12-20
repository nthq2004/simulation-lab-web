// 汇总导出所有模块，供 consys.js 一次性引入
// 自动生成的聚合模块 — 如果需要增减模块，请在此文件中修改

// tools
import { Workflow } from './tools/Workflow.js';
import { CircuitSolver } from './tools/CircuitSolver.js';
import { PneumaticSolver } from './tools/PneumaticSolver.js';
import { Show } from './tools/Show.js';
import { perfMonitor } from './tools/PerformanceMonitor.js';
import { DigitalSolver } from './tools/DigitalSolver.js';
import { MicrocontrollerSolver } from './tools/MicrocontrollerSolver.js';
import { MCS51Solver } from './tools/MCS51Solver.js';
import { signalBridge, SignalBridge } from './tools/SignalBridge.js';
import { EventBus } from './tools/EventBus.js';
import { EquipmentPool, EngineRoomEquipment } from './tools/EquipmentPool.js';
import { ThermalSolver } from './tools/ThermalSolver.js';
import { S7200Solver } from './tools/S7200Solver.js';
import { RefrigerationSolver, satTemp as refrigSatTemp, satPress as refrigSatPress } from './tools/RefrigerationSolver.js';
import { AirConditioningSolver } from './tools/AirConditioningSolver.js';
import { PurifierSolver } from './tools/PurifierSolver.js';
import { BoilerSolver } from './tools/BoilerSolver.js';
import { FuelSupplySolver } from './tools/FuelSupplySolver.js';
import { GensetSafetySolver } from './tools/GensetSafetySolver.js';
import { GensetStartSolver } from './tools/GensetStartSolver.js';
import { CoolingWaterSolver } from './tools/CoolingWaterSolver.js';
import { AC600Solver } from './tools/AC600Solver.js';

// components
import { LeakDetector } from './components/LeakDetector.js';
import { AirBottle } from './components/AirBottle.js';
import { PressRegulator } from './components/PressRegulator.js';
import { PneumaticSetter } from './components/PneumaticSetter.js';
import { PneumaticDiffTransmitter } from './components/PneumaticDiffTransmitter.js';
import { PressMeter } from './components/PressMeter.js';
import { TeeConnector } from './components/TeeConnector.js';
import { StopValve } from './components/StopValve.js';
import { ThreeWayChangeoverValve } from './components/ThreeWayChangeoverValve.js';
import { PressureCalibrationBench } from './components/PressureCalibrationBench.js';
import { Pump } from './components/Pump.js';
import { Cooler } from './components/Cooler.js';
import { Engine } from './components/Engine.js';
import { WaterTankSystem } from './components/WatertankSystem.js';
import { WaterTankTwoPos } from './components/WaterTankTwoPos.js';
import { WaterTankLevelControl } from './components/WaterTankLevelControl.js';
import { PressureWaterTankControl } from './components/PressureWaterTankControl.js';
import { PressureWaterTank } from './components/PressureWaterTank.js';
import { PressSwitchContact } from './components/PressSwitchContact.js';
import { ManualAutoSwitch } from './components/ManualAutoSwitch.js';
import { PushManualAutoSwitch } from './components/PushManualAutoSwitch.js';
import { DiffTransmitter } from './components/DiffTransmitter.js';
import { BubbleLevelTransmitter } from './components/BubbleLevelTransmitter.js';
import { PIDController } from './components/PID.js';
import { OvenSystem } from './components/OvenSystem.js';
import { ElecValve } from './components/ElecValve.js';
import { DpFlowIndicator } from './components/DpFlowIndicator.js';
import { ImpellerFlowIndicator } from './components/ImpellerFlowIndicator.js';
import { Rotameter } from './components/Rotameter.js';
import { LVDTPressureSensor } from './components/LVDT.js';
import { TempTransmitter } from './components/TempTransmitter.js';
import { PressTransmitter } from './components/PressTransmitter.js';
import { SmartPressTransmitter } from './components/SmartPressTransmitter.js';
import { Rosemount475 } from './components/Rosemount475.js';
import { VoltageTransmitter } from './components/VoltageTransmitter.js';
import { DCPower } from './components/DCPower.js';
import { DCCurrent } from './components/DCCurrent.js';
import { DCVoltage } from './components/DCVoltage.js';
import { AmpMeter } from './components/AmpMeter.js';
import { VariResistor } from './components/VariResistor.js';
import { Potentiometer } from './components/Potentiometer.js';
import { Resistor } from './components/Resistor.js';
import { Multimeter } from './components/Multimeter.js';
import { MF47Multimeter } from './components/MF47Multimeter.js';
import { OpAmp } from './components/OpAmp.js';
import { Ground } from './components/Gnd.js';
import { PotentialTerminal } from './components/PotentialTerminal.js';
import { SolenoidValve } from './components/SolenoidValve.js';
import { Monitor } from './components/Monitor.js';
import { ProcessCalibrator } from './components/ProcessCalibrator.js';
import { VoltageRelay } from './components/VoltageRelay.js';
import { ACPower } from './components/ACPower.js';
import { Oscilloscope_tri } from './components/Osc_tri.js';
import { Oscilloscope } from './components/Oscilloscope.js';
import { SignalGenerator } from './components/SignalGenerator.js';
import { Capacitor } from './components/Capacitor.js';
import { JFET } from './components/JFET.js';
import { Diode } from './components/Diode.js';
import { Transistor } from './components/Transistor.js';
import { NpnTempSensor } from './components/NpnTempSensor.js';
import { RealResistor } from './components/RealResistor.js';
import { RealVariResistor } from './components/RealVariResistor.js';
import { RealDiode } from './components/RealDiode.js';
import { RealCapacitor } from './components/RealCapacitor.js';
import { Zener } from './components/Zener.js';
import { RealZener } from './components/RealZener.js';
import { LED } from './components/LED.js';
import { RealLED } from './components/RealLED.js';
import { DIAC } from './components/DIAC.js';
import { RealDIAC } from './components/RealDIAC.js';
import { Photodiode } from './components/Photodiode.js';
import { RealPhotodiode } from './components/RealPhotodiode.js';
import { Phototransistor } from './components/Phototransistor.js';
import { RealPhototransistor } from './components/RealPhototransistor.js';
import { CoolingSystem } from './components/CoolingSystem.js';
import { FuelOilHeater } from './components/FuelHeaterSystem.js';
import { PressRelay } from './components/PressRelay.js';
import { AudioVisualAlarm } from './components/AudioVisualAlarm.js';
import { NormallyClosedPushButton } from './components/ButtonStop.js';
import { BusConnector } from './components/BusConnector.js';
import { BusTermResistor } from './components/BusTermResistor.js';
import { CanBusDevice } from './device/CanBusDevice.js';

import { WaterBath } from './components/WaterBath.js';
import { BimetallicThermometer } from './components/Bimetallicthermometer.js';
import { MercuryThermometer } from './components/Mercurythermometer.js';
import { TempMeter } from './components/TempMeter.js';
import { IRThermometer } from './components/IRthermometer.js';
import { BourdonTube } from './components/BourdonTube.js';
import { SCR } from './components/Scr.js';
import { RealScr } from './components/RealScr.js';
import { RealTransistor } from './components/RealTransistor.js';
import { DiaphragmGauge } from './components/DiaphragmGauge.js';
import { IGBT } from './components/IGBT.js';
import { RealIGBT } from './components/RealIGBT.js';
import { Mosfet } from './components/Mosfet.js';
import { RealMosfet } from './components/RealMosfet.js';
import { IncandescentLamp } from './components/IncandescentLamp.js';
import { RealIncandescentLamp } from './components/RealIncandescentLamp.js';
import { IC7805 } from './components/IC7805.js';
import { RealControlTransformer } from './components/RealControlTransformer.js';
import { Switch } from './components/Switch.js';
import { PictureImage } from './components/PictureImage.js';
import { Triac } from './components/Triac.js';
import { RealTriac } from './components/RealTriac.js';
import { Inductor } from './components/Inductor.js';
import { UJT } from './components/ujt.js';
import { RealUJT } from './components/Realujt.js';
import { CurrentTransformer } from './components/CurrentTransformer.js';
import { ACVoltmeter } from './components/ACVoltmeter.js';
import { PotentialTransformer } from './components/PotentialTransformer.js';
import { SinglePhaseFuse } from './components/SinglePhaseFuse.js';
import { NiMHBattery } from './components/NiMHBattery.js';
import { LeadAcidBattery } from './components/LeadAcidBattery.js';
import { SingleLeadAcidBattery } from './components/SingleLeadAcidBattery.js';
import { ChargeBoard } from './components/ChargeBoard.js';
import { Busbar3P } from './components/Busbar3P.js';
import { SyncGenerator3P } from './components/SyncGenerator3P.js';
import { MarineHVGenerator } from './components/MarineHVGenerator.js';
import { EmergencyGenerator3P } from './components/EmergencyGenerator3P.js';
import { EmergencyMainsSwitch } from './components/EmergencyMainsSwitch.js';
import { TieSwitch } from './components/TieSwitch.js';
import { MarineMainsSwitch } from './components/MarineMainsSwitch.js';
import { VacuumCircuitBreaker } from './components/VacuumCircuitBreaker.js';
import { MarineElectronicTrip } from './components/MarineElectronicTrip.js';
import { GeneratorRemotePanel } from './components/GeneratorRemotePanel.js';
import { HvGenRemotePanel } from './components/HvGenRemotePanel.js';
import { HvGenProtection } from './components/HvGenProtection.js';
import { EmergencyPanel } from './components/EmergencyPanel.js';
import { ShipAutoControl } from './components/ShipAutoControl.js';
import { ThreePhaseLoad } from './components/ThreePhaseLoad.js';
import { HvThreePhaseLoad } from './components/HvThreePhaseLoad.js';
import { SimpleVCB } from './components/SimpleVCB.js';
import { SimpleHVGenerator } from './components/SimpleHVGenerator.js';
import { HvTransformer } from './components/HvTransformer.js';
import { HvPowerOneLine } from './components/HvPowerOneLine.js';
import { LvPowerOneLine } from './components/LvPowerOneLine.js';
import { LvSwitchPanel } from './components/LvSwitchPanel.js';
import { ImportantDistPanel } from './components/ImportantDistPanel.js';
import { HvSwitchPanel } from './components/HvSwitchPanel.js';
import { HvTester } from './components/HvTester.js';
import { HvGroundMonitor } from './components/HvGroundMonitor.js';
import { HvDischargeRod } from './components/HvDischargeRod.js';
import { HvGroundingCable } from './components/HvGroundingCable.js';
import { HeavyLoadInquiry } from './components/HeavyLoadInquiry.js';
import { SmallLamp } from './components/SmallLamp.js';
import { Hydrometer } from './components/Hydrometer.js';
import { GeneratorFrequencyMeter } from './components/FrequencyMeter.js';
import { DigitalFrequencyMeter } from './components/DigitalFrequencyMeter.js';
import { Wattmeter } from './components/Wattmeter.js';
import { ElecMeter } from './components/ElecMeter.js';
import { PowerFactor } from './components/PowerFactor.js';
import { KwhMeter } from './components/KwhMeter.js';
import { InsulationIndicator } from './components/InsulationIndicator.js';
import { InsulationMonitor } from './components/InsulationMonitor.js';


// lib
import { HistoryManager } from './lib/HistoryManager.js';
import { ConnectionManager } from './lib/ConnectionManager.js';
import { Renderer } from './lib/Renderer.js';
import { UIManager } from './lib/UIManager.js';
import { WorkflowManager } from './lib/WorkflowManager.js';
import { PageManager } from './lib/PageManager.js';

// can
import { AIModule } from './can/AI.js';
import { AOModule } from './can/AO.js';
import { DIModule } from './can/DI.js';
import { DOModule } from './can/DO.js';
import { CentralComputer } from './can/CentralComputer.js';
import { CANBus, createCANSystem } from './can/CANBUS.js';
import { BUSCON } from './can/BUSCON.js';

// digital components
import { DigitalBase } from './digital/DigitalBase.js';
import { AND, OR, NOT, NAND, NOR, XOR } from './digital/LogicGates.js';
import { DFlipFlop, JKFlipFlop, ClockGen, Counter } from './digital/Sequential.js';
import { ADC, DAC } from './digital/Interfaces.js';
import { MCU } from './digital/MCU.js';
import { Timer555 } from './digital/Timer555.js';
import { MCS51 } from './digital/MCS51.js';

//new01
import {RealPT100} from './components/RealPT100.js';
import {DryResistanceFurnace} from './components/DryResistanceFurnace.js';
import {StdPlatinumThermometer} from './components/StdPlatinumThermometer.js';
import {RealTC} from './components/RealTC.js';
import {ThreeValve} from './components/ThreeValve.js';
import {StrainCylinderSensor} from './components/PressSensor.js';
import { PneumaticValve } from './components/Actuator.js';
import { AirCompressor} from './components/AirCompressor.js';
import { CheckValve } from './components/CheckValve.js';
import { CompressorLocalPanel } from './components/CompressorLocalPanel.js';
import { CompressorRemotePanel } from './components/CompressorRemotePanel.js';
import { LubeOilPump } from './components/LubeOilPump.js';
import { LubeOilPumpLocalPanel } from './components/LubeOilPumpLocalPanel.js';
import { LubeOilPumpRemotePanel } from './components/LubeOilPumpRemotePanel.js';
import { OilFilter } from './components/OilFilter.js';
import { LubeOilTank } from './components/LubeOilTank.js';
// 风油切断装置（第九章第三节）
import { WindFuelCutoffDemo } from './components/WindFuelCutoffDemo.js';
import { CarriageControl } from './components/CarriageControl.js';
import { PartialLoadPanel } from './components/PartialLoadPanel.js';
import { FanUnitPanel } from './components/FanUnitPanel.js';
import { OilPumpUnitPanel } from './components/OilPumpUnitPanel.js';
// 船舶机舱监视报警系统（K-Chief 600，第十章第四节）
import { KChiefConsole } from './components/KChiefConsole.js';
import { ExtensionAlarmUnit } from './components/ExtensionAlarmUnit.js';
import { FieldbusTopology } from './components/FieldbusTopology.js';
import { DeadmanPanel } from './components/DeadmanPanel.js';
import { MainEngineLubeOilMimic } from './components/MainEngineLubeOilMimic.js';
// 主机遥控系统 AC 600（MAN B&W AutoChief 600）
import { Ac600ConsolePanel } from './components/Ac600ConsolePanel.js';
import { Ac20ConsolePanel } from './components/Ac20ConsolePanel.js';
import { Ac600LocalPanel } from './components/Ac600LocalPanel.js';
import { Ac20LocalPanel } from './components/Ac20LocalPanel.js';
import { Ac600PneumaticSystem } from './components/Ac600PneumaticSystem.js';
import { Ac20PneumaticSystem } from './components/Ac20PneumaticSystem.js';
import { PneumaticScan } from './components/PneumaticScan.js';
import { Ac600Mimic } from './components/Ac600Mimic.js';
import { MeEngineMimic } from './components/MeEngineMimic.js';
// 火灾报警系统组件
import { FireAlarmController } from './components/FireAlarmController.js';
import { SmokeDetector } from './components/SmokeDetector.js';
import { FlameDetector } from './components/FlameDetector.js';
import { HeatDetector } from './components/HeatDetector.js';
import { ManualCallPoint } from './components/ManualCallPoint.js';
import { SprinklerHead } from './components/SprinklerHead.js';
import { FireControlPanel } from './components/FireControlPanel.js';
import { Lighter } from './components/Lighter.js';
import { HairDryer } from './components/HairDryer.js';
import { SmokeGenerator } from './components/SmokeGenerator.js';
import { AddressWriter } from './components/AddressWriter.js';
import { CanAnalyzer } from './components/CanAnalyzer.js';
import { FireSimulator } from './components/FireSimulator.js';
import { PageLink } from './components/PageLink.js';
import { StandbyOrderSwitch } from './components/StandbyOrderSwitch.js';
import { CoolingSys } from './components/CoolingSys.js';
import { RefrigerationSystem } from './components/RefrigerationSystem.js';
import { AirConditioningSystem } from './components/AirConditioningSystem.js';
import { CompressorControlPanel } from './components/CompressorControlPanel.js';
import { TempSettingPanel } from './components/TempSettingPanel.js';
import { ACControlPanel } from './components/ACControlPanel.js';
import { SafetyAlarmPanel } from './components/SafetyAlarmPanel.js';
import { EPC50Controller } from './components/EPC50Controller.js';
import { EPC60Panel } from './components/EPC60Panel.js';   // 旧版 EPC-60 面板，本工程不使用，保留备用
import { EPC60SystemMimic } from './components/EPC60SystemMimic.js';
import { EPC50BController } from './components/EPC50BController.js';
import { FuelSupplyMimic } from './components/FuelSupplyMimic.js';
import { GensetSafetyMimic } from './components/GensetSafetyMimic.js';
import { GensetStartMimic } from './components/GensetStartMimic.js';
import { CoolingWaterMimic } from './components/CoolingWaterMimic.js';
import { CoolingWaterPID } from './components/CoolingWaterPID.js';
import { PurifierStatusPanel } from './components/PurifierStatusPanel.js';
import { PurifierSystem } from './components/PurifierSystem.js';
import { PurifierLocalPanel } from './components/PurifierLocalPanel.js';
import { BoilerSystemDiagram } from './components/BoilerSystemDiagram.js';
import { BoilerLocalPanel } from './components/BoilerLocalPanel.js';
import { BoilerWiringDiagram } from './components/BoilerWiringDiagram.js';
import { NTCThermistor} from './components/NtcThermistor.js';
import { NTCtempTransmitter } from './components/NtctempTransmitter.js';
import { MagneticFlipLevelGauge } from './components/MagneticFlipLevelGauge.js';
import { GlassPlateLevelGauge } from './components/GlassPlateLevelGauge.js';
import { SmartAnalogSwitch } from './components/SmartAnalogSwitch.js';
import { DMMController } from './components/DMMController.js';
import { ConstantCurrentSource } from './components/ConstantCurrentSource.js';
import { GalvanometerHead } from './components/GalvanometerHead.js';
import { ClampMeter } from './components/ClampMeter.js';
import { DigitClampMeter } from './components/DigitClampMeter.js';
import { HallClampMeter } from './components/HallClampMeter.js';
import { Megohmmeter } from './components/Megohmmeter.js';
import { DigitMegohmMeter } from './components/DigitMegohmMeter.js';
import { RealMegohmMeter } from './components/RealMegohmMeter.js';
import { ACPower3P } from './components/ACPower3P.js';
import { TsCurveDisplay } from './components/TsCurveDisplay.js';
import { ThreePhaseMotor } from './components/ThreePhaseMotor.js';
import { MotorTerminalBox } from './components/MotorTerminalBox.js';
import { InductionMotor } from './components/InductionMotor.js';
import { InductionMotor2 } from './components/InductionMotor2.js';
import { WoundRotorMotor } from './components/WoundRotorMotor.js';
import { DiagramWireLink } from './components/DiagramWireLink.js';
import { RotorResistorBank } from './components/RotorResistorBank.js';
import { VariablePoleMotor } from './components/VariablePoleMotor.js';
import { ThreePhaseContactor } from './components/ThreePhaseContactor.js';
import { DiscElectromagneticBrake } from './components/DiscElectromagneticBrake.js';
import { FeelerGauge } from './components/FeelerGauge.js';
import { ContactCurveDisplay } from './components/ContactCurveDisplay.js';
import { ThermalOverloadRelay } from './components/ThermalOverloadRelay.js';
import { ThreePhaseACB } from './components/ThreePhaseACB.js';
import { ThreePhaseACB2 } from './components/ThreePhaseACB2.js';
import { MoldedCaseCircuitBreaker } from './components/MoldedCaseCircuitBreaker.js';
import { DiagramThreePhaseACB } from './components/DiagramThreePhaseACB.js';
import { DistributionBox } from './components/DistributionBox.js';
import { ShorePowerMainSwitch } from './components/ShorePowerMainSwitch.js';
import { ShorePowerBox } from './components/ShorePowerBox.js';
import { NegativeSeqRelay } from './components/NegativeSeqRelay.js';
import { DiagramACPower3P } from './components/DiagramACPower3P.js';
import { DiagramStartButton } from './components/DiagramStartButton.js';
import { DiagramStopButton } from './components/DiagramStopButton.js';
import { DiagramNOButton } from './components/DiagramNOButton.js';
import { DiagramNCButton } from './components/DiagramNCButton.js';
import { DiagramSPDT } from './components/DiagramSPDT.js';
import { DiagramBus3P } from './components/DiagramBus3P.js';
import { DiagramKnifeSwitch3P } from './components/DiagramKnifeSwitch3P.js';
import { DiagramSelectorSwitch } from './components/DiagramSelectorSwitch.js';
import { ChangeoverSwitch } from './components/ChangeoverSwitch.js';
import { DiagramRails } from './components/DiagramRails.js';
import { DiagramTerminalPair } from './components/DiagramTerminalPair.js';
import { DemoPressureContact } from './components/DemoPressureContact.js';
import { PressureSimulator } from './components/PressureSimulator.js';
import { ReversePowerRelay } from './components/ReversePowerRelay.js';
import { Syncroscope } from './components/Syncroscope.js';
import { LampRotationSync } from './components/LampRotationSync.js';
import { JSZ3 } from './components/JSZ3.js';
import { SP4TSwitch } from './components/SP4TSwitch.js';
import { UPS } from './components/UPS.js';
import { JSZ3N } from './components/JSZ3N.js';
import { MotorControlBox } from './components/MotorControlBox.js';
import { SinamicsV20 } from './components/SinamicsV20.js';
import { GroundBusBar } from './components/GroundBusBar.js';
import { ThreePhaseMotor3D } from './components/ThreePhaseMotor3D.js';
import { InductionMotorExploded } from './components/InductionMotorExploded.js';
import { T568BCableBench } from './components/T568BCableBench.js';
import { CableTypesBench } from './components/CableTypesBench.js';
import { LowVoltageGroundCable } from './components/LowVoltageGroundCable.js';
import { PC } from './components/PC.js';
import { NetworkSwitch } from './components/NetworkSwitch.js';
import { L3Switch } from './components/L3Switch.js';
import { Router } from './components/Router.js';
import { NetServer } from './components/NetServer.js';
import { FluorescentLamp } from './components/FluorescentLamp.js';
import { Ballast } from './components/Ballast.js';
import { Starter } from './components/Starter.js';
import { MotorStarterPanel } from './components/MotorStarterPanel.js';
import { ElectronicsPanel } from './components/ElectronicsPanel.js';
import { PPEPanel } from './components/PPEPanel.js';

import { SealedOilTank } from './components/SealedOilTank.js';

// gateway
import { SerialGateway } from './gateway/SerialGateway.js';
import { WebSocketGateway } from './gateway/WebSocketGateway.js';
import { ProtocolAdapter } from './gateway/ProtocolAdapter.js';
import { GatewayController, GatewayPanel } from './gateway/GatewayUI.js';

// device
import { BaseDevice } from './device/BaseDevice.js';
import { DeviceManager } from './device/DeviceManager.js';
import { ContactorDevice } from './device/ContactorDevice.js';
import { ContactorCoil } from './device/ContactorCoil.js';
import { MainContact } from './device/MainContact.js';
import { AuxNOContact } from './device/AuxNOContact.js';
import { AuxNCContact } from './device/AuxNCContact.js';
import { PageLinkDevice } from './device/PageLinkDevice.js';
import { LKAuxContact } from './device/LKAuxContact.js';
import { MasterControllerDevice } from './device/MasterControllerDevice.js';
import { MasterController } from './components/MasterController.js';
import { BridgeRectifier } from './components/BridgeRectifier.js';
import { OverCurrentDevice } from './device/OverCurrentDevice.js';
import { OverCurrentCoil } from './device/OverCurrentCoil.js';
import { OverCurrentNOContact } from './device/OverCurrentNOContact.js';
import { BrakeActuator } from './device/BrakeActuator.js';
import { ControlTransformer } from './device/ControlTransformer.js';
import { ThermalRelayDevice } from './device/ThermalRelayDevice.js';
import { ThermalHeatElement } from './device/ThermalHeatElement.js';
import { ThermalNOContact } from './device/ThermalNOContact.js';
import { ThermalNCContact } from './device/ThermalNCContact.js';
import { TimeRelayDevice } from './device/TimeRelayDevice.js';
import { TimeRelayCoil } from './device/TimeRelayCoil.js';
import { TimeDelayNOContact } from './device/TimeDelayNOContact.js';
import { TimeDelayNCContact } from './device/TimeDelayNCContact.js';

// PLC CPU（S7-200 SMART ST20）与扩展模块（EM AI04 / AQ04）与 STEP7 上位机
import { S7_200_SMART_ST20 } from './components/S7_200_SMART_ST20.js';
import { S7_200_EM_Base } from './components/S7200_EM_Base.js';
import { S7_200_EM_AI04 } from './components/S7200_EM_AI04.js';
import { S7_200_EM_AQ04 } from './components/S7200_EM_AQ04.js';
import { S7_200_EM_DI08 } from './components/S7200_EM_DI08.js';
import { S7_200_EM_DQ08 } from './components/S7200_EM_DQ08.js';
import { STEP7PC } from './components/STEP7PC.js';
import { SpeedTransmitter } from './components/SpeedTransmitter.js';
import { ValvePositionTransmitter } from './components/ValvePositionTransmitter.js';
import { DigitalTachometer } from './components/DigitalTachometer.js';

// 导出所有聚合的符号
export {
    Workflow, CircuitSolver, PneumaticSolver, Show, perfMonitor,
    DigitalSolver, MicrocontrollerSolver, MCS51Solver, signalBridge, SignalBridge,
    EventBus, EquipmentPool, EngineRoomEquipment, ThermalSolver, S7200Solver,
    RefrigerationSolver, refrigSatTemp, refrigSatPress,
    AirConditioningSolver, PurifierSolver, BoilerSolver, FuelSupplySolver, GensetSafetySolver, CoolingWaterSolver,
    GensetStartSolver,
    AC600Solver,
    S7_200_SMART_ST20,
    S7_200_EM_Base, S7_200_EM_AI04, S7_200_EM_AQ04, S7_200_EM_DI08, S7_200_EM_DQ08, STEP7PC,
    SpeedTransmitter, ValvePositionTransmitter, DigitalTachometer,
};

export {
    LeakDetector, AirBottle, PressRegulator, PneumaticSetter, PneumaticDiffTransmitter, PressMeter, TeeConnector, StopValve,
    ThreeWayChangeoverValve, PressureCalibrationBench, Pump, 
    Cooler, Engine,WaterBath,RealPT100,RealTC,DryResistanceFurnace,StdPlatinumThermometer,
    WaterTankSystem, WaterTankTwoPos, WaterTankLevelControl, PressureWaterTankControl,
    PressureWaterTank, PressSwitchContact, ManualAutoSwitch, PushManualAutoSwitch,
    DiffTransmitter, BubbleLevelTransmitter,
    PIDController, OvenSystem, ElecValve, DpFlowIndicator, ImpellerFlowIndicator, Rotameter,
    LVDTPressureSensor, TempTransmitter, PressTransmitter, SmartPressTransmitter, Rosemount475,
    VoltageTransmitter, DCPower, DCCurrent, DCVoltage, AmpMeter, VariResistor, Potentiometer, Resistor, Multimeter, MF47Multimeter, OpAmp, Ground, PotentialTerminal, SolenoidValve,
    Monitor, ProcessCalibrator,
    VoltageRelay, ACPower, Oscilloscope_tri, Oscilloscope, SignalGenerator, Capacitor, JFET, 
    Diode, RealDiode, RealCapacitor, Zener, RealZener, LED, RealLED, DIAC, RealDIAC, Photodiode, RealPhotodiode, Phototransistor, RealPhototransistor, Transistor, NpnTempSensor, RealResistor, RealVariResistor, CoolingSystem,
    FuelOilHeater, PressRelay, AudioVisualAlarm, NormallyClosedPushButton,
    BusConnector, BusTermResistor, CanBusDevice};

export {    
    HistoryManager, ConnectionManager, Renderer, UIManager, WorkflowManager, PageManager,
    AIModule, AOModule, DIModule, DOModule, CentralComputer, CANBus, createCANSystem, BUSCON
};

export {
    ThreeValve,StrainCylinderSensor,PneumaticValve,AirCompressor,CoolingSys,NTCThermistor,
    CheckValve, CompressorLocalPanel, CompressorRemotePanel, PageLink, StandbyOrderSwitch,
    LubeOilPump, LubeOilPumpLocalPanel, LubeOilPumpRemotePanel, OilFilter, LubeOilTank,
    WindFuelCutoffDemo, PartialLoadPanel, FanUnitPanel, OilPumpUnitPanel,
    CarriageControl,
    KChiefConsole, ExtensionAlarmUnit, FieldbusTopology, DeadmanPanel, MainEngineLubeOilMimic,
    Ac600ConsolePanel, Ac600LocalPanel, Ac600PneumaticSystem, Ac20PneumaticSystem, Ac600Mimic, MeEngineMimic,
    PneumaticScan,
    Ac20ConsolePanel, Ac20LocalPanel,
    FireAlarmController, SmokeDetector, FlameDetector, HeatDetector, ManualCallPoint, SprinklerHead, FireControlPanel,
    Lighter, HairDryer, SmokeGenerator, AddressWriter, CanAnalyzer, FireSimulator,
    NTCtempTransmitter,    BimetallicThermometer,MercuryThermometer,TempMeter,IRThermometer,
    BourdonTube,DiaphragmGauge,SCR,RealScr,RealTransistor,IGBT,RealIGBT,Mosfet,RealMosfet,MagneticFlipLevelGauge,
    GlassPlateLevelGauge,SealedOilTank,SmartAnalogSwitch,DMMController,ConstantCurrentSource,
    GalvanometerHead,ClampMeter,DigitClampMeter,HallClampMeter,
    Megohmmeter,DigitMegohmMeter,RealMegohmMeter,ACPower3P,DiagramACPower3P,ThreePhaseMotor,MotorTerminalBox,InductionMotor,InductionMotor2,WoundRotorMotor,RotorResistorBank,DiagramWireLink,VariablePoleMotor,
    IncandescentLamp,RealIncandescentLamp,RealControlTransformer,Switch,Triac,RealTriac,Inductor,UJT,RealUJT,CurrentTransformer,PictureImage,
    ACVoltmeter,PotentialTransformer,SinglePhaseFuse,NiMHBattery,GeneratorFrequencyMeter,DigitalFrequencyMeter,Wattmeter,ElecMeter,PowerFactor,KwhMeter,
    IC7805,TsCurveDisplay,ThreePhaseContactor,DiscElectromagneticBrake,FeelerGauge,ContactCurveDisplay,ThermalOverloadRelay,ThreePhaseACB,ThreePhaseACB2,MoldedCaseCircuitBreaker,DiagramThreePhaseACB,JSZ3,JSZ3N,
    FluorescentLamp,Ballast,Starter,DiagramStartButton,DiagramStopButton,DiagramNOButton,DiagramNCButton,DiagramSPDT,
    DiagramBus3P, DiagramKnifeSwitch3P, DiagramSelectorSwitch, ChangeoverSwitch, DiagramRails, DiagramTerminalPair, DemoPressureContact, PressureSimulator,
    SingleLeadAcidBattery, SmallLamp, LeadAcidBattery, ChargeBoard, Hydrometer,
    Busbar3P, SyncGenerator3P, MarineHVGenerator, EmergencyGenerator3P, MarineMainsSwitch, VacuumCircuitBreaker, EmergencyMainsSwitch, TieSwitch, MarineElectronicTrip, GeneratorRemotePanel, HvGenRemotePanel, HvGenProtection,
    ShipAutoControl, ThreePhaseLoad, HvThreePhaseLoad, SimpleVCB, SimpleHVGenerator, HvTransformer, HvPowerOneLine, LvPowerOneLine, HvSwitchPanel, LvSwitchPanel, ImportantDistPanel, HvTester, HvGroundMonitor, HvDischargeRod, HvGroundingCable,
    HeavyLoadInquiry,
    ReversePowerRelay, Syncroscope, LampRotationSync, SP4TSwitch,
    UPS, MotorStarterPanel, ElectronicsPanel, PPEPanel,
    MotorControlBox,
    SinamicsV20,
    GroundBusBar,
    ThreePhaseMotor3D,
    InductionMotorExploded,
    T568BCableBench,
    CableTypesBench,
    LowVoltageGroundCable,
    PC,
    NetworkSwitch,
    L3Switch,
    Router,
    NetServer,
    DistributionBox, ShorePowerMainSwitch, ShorePowerBox, NegativeSeqRelay, InsulationIndicator, InsulationMonitor,
    EmergencyPanel,
    RefrigerationSystem, AirConditioningSystem, CompressorControlPanel, TempSettingPanel, ACControlPanel, SafetyAlarmPanel,
    EPC50Controller, EPC60Panel, EPC60SystemMimic, PurifierStatusPanel, PurifierSystem, PurifierLocalPanel,
    EPC50BController, FuelSupplyMimic, GensetSafetyMimic, GensetStartMimic, CoolingWaterMimic, CoolingWaterPID,
    BoilerSystemDiagram, BoilerLocalPanel, BoilerWiringDiagram
};


// gateway exports
export {
    SerialGateway, WebSocketGateway, ProtocolAdapter,
    GatewayController, GatewayPanel,
};

// device exports
export {
    BaseDevice, DeviceManager, ContactorDevice,
    ContactorCoil, MainContact, AuxNOContact, AuxNCContact, ControlTransformer,
    PageLinkDevice,
    LKAuxContact, MasterControllerDevice, MasterController,
    BridgeRectifier, OverCurrentDevice, OverCurrentCoil, OverCurrentNOContact, BrakeActuator,
    ThermalRelayDevice, ThermalHeatElement, ThermalNOContact, ThermalNCContact,
    TimeRelayDevice, TimeRelayCoil, TimeDelayNOContact, TimeDelayNCContact,
};

// digital exports
export {
    DigitalBase,
    AND, OR, NOT, NAND, NOR, XOR,
    DFlipFlop, JKFlipFlop, ClockGen, Counter,
    ADC, DAC,
    MCU,
    Timer555,
    MCS51,
};

